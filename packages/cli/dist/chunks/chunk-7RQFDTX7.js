import {
  assertEntryLifetimes,
  assertNoCaveatLimits,
  canonicalOwnerDid,
  entryLifetimeOf
} from "./chunk-7GW32CHO.js";
import {
  DEFAULT_MANIFEST_SPACE,
  ENCRYPTION_MANIFEST_SPACE,
  ENCRYPTION_PERMISSION_SERVICE,
  ManifestValidationError,
  applyPrefix,
  deviceRefusal,
  deviceRefusalMessage,
  expandActionShortNames,
  expandPermissionEntry,
  isBiometricsKeyResource,
  isDeviceDefaultDecrypt,
  isRawEncryptionPermission,
  isSecretsKeyResource,
  isSharePublishingPrefixDecrypt,
  parseExpiry,
  resolveManifest
} from "./chunk-2FZ6FRP6.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import {
  resolveSpaceUri
} from "./chunk-BOP74OOE.js";
import {
  ProfileManager,
  resolveProfileOperatorType,
  resolveProfilePosture
} from "./chunk-U5T4FU5G.js";
import {
  PRIVATE_FILE_MODE,
  fileExists
} from "./chunk-RZA2BIBK.js";
import {
  SHARE_PUBLISHING_MANIFEST,
  SHARE_PUBLISHING_MANIFEST_REF
} from "./chunk-3U543KD5.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/lib/permissions.ts
import { appendFile, chmod, readFile } from "fs/promises";
import { join } from "path";
import {
  buildPermissionRequestArtifact,
  isPermissionRequestArtifact
} from "@tinycloud/operations/artifacts";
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
  writeJsonAtomic
} from "@tinycloud/operations/state";

// src/lib/secret-keys.ts
import { BOT_HISTORY_KEY_PATH, MAX_SECRET_SCOPE_LENGTH, parseSecretCatalogKey, SECRET_SCOPE_RE, secretKeyPath } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
function isBotHistoryScope(scope) {
  return BOT_HISTORY_KEY_PATH.startsWith(`secrets/scoped/${scope}/`);
}
var VAULT_PREFIX = "vault/secrets/";
function secretKeyResourceForVaultPath(networkId, vaultPath) {
  if (!vaultPath.startsWith(VAULT_PREFIX)) return void 0;
  const parsed = parseSecretCatalogKey(vaultPath.slice(VAULT_PREFIX.length));
  if (parsed === void 0) return void 0;
  try {
    const network = parseEncryptionResource(networkId);
    if (network.kind !== "network") return void 0;
    return formatKeyResource(network.networkId, secretKeyPath(parsed.name, parsed.scope));
  } catch {
    return void 0;
  }
}
function secretKeyResource(networkId, keyPath) {
  return formatKeyResource(networkId, keyPath);
}
var LAST_CLI_WITHOUT_NAME_CAP = "1.8.0";
function unreadableSecretNote(flags) {
  const cli = `CLI version ${LAST_CLI_WITHOUT_NAME_CAP} or earlier.`;
  const cannot = "so this version can't read or delete it.";
  if (flags.nameTooLong && flags.scopeTooLong) {
    return `Name and scope are longer than 64 characters, ${cannot} Rename it and move it to a shorter scope with ${cli}`;
  }
  if (flags.nameTooLong) return `Name is longer than 64 characters, ${cannot} Rename it with ${cli}`;
  if (flags.scopeTooLong) return `Scope is longer than 64 characters, ${cannot} Move it to a shorter scope with ${cli}`;
  return void 0;
}
function isOverlongStoredScope(rawScope) {
  const trimmed = rawScope?.trim();
  return trimmed !== void 0 && trimmed.length > MAX_SECRET_SCOPE_LENGTH && SECRET_SCOPE_RE.test(trimmed);
}

// ../sdk-core/src/capabilities.ts
import { encryptionResourceContains } from "@tinycloud/sdk-services/encryption/resource";
function normalizeSpace(space) {
  if (!space.startsWith("tinycloud:")) {
    return space;
  }
  const lastColon = space.lastIndexOf(":");
  if (lastColon === -1 || lastColon === space.length - 1) {
    return space;
  }
  return space.slice(lastColon + 1);
}
function isCapabilitySubset(requested, granted) {
  const missing = [];
  for (const req of requested) {
    const matchingScope = granted.filter(
      (entry) => canonicalizeEntryScopeMatches(req, entry)
    );
    const requestedActions = expandActionShortNames(
      req.service,
      req.actions
    );
    const grantedActions = matchingScope.flatMap(
      (entry) => expandActionShortNames(entry.service, entry.actions)
    );
    const namedKeyRequest = req.service === "tinycloud.encryption" && req.path.startsWith("urn:tinycloud:encryption:") && req.path.includes("/");
    const covered = requestedActions.every(
      (requestedAction) => grantedActions.some((grantedAction) => namedKeyRequest ? grantedAction === requestedAction : actionContains(grantedAction, requestedAction))
    );
    if (!covered) {
      missing.push(cloneEntry(req));
    }
  }
  return { subset: missing.length === 0, missing };
}
function canonicalizeEntryScopeMatches(requested, granted) {
  if (requested.service !== granted.service) {
    return false;
  }
  if (normalizeSpace(requested.space ?? DEFAULT_MANIFEST_SPACE) !== normalizeSpace(granted.space ?? DEFAULT_MANIFEST_SPACE)) {
    return false;
  }
  const namedKeyRequest = requested.service === "tinycloud.encryption" && requested.path.startsWith("urn:tinycloud:encryption:") && requested.path.includes("/");
  const coveredPath = namedKeyRequest ? encryptionResourceContains(granted.path, requested.path) : pathContains(granted.path, requested.path);
  if (!coveredPath) {
    return false;
  }
  if (!recapCaveatsEqual(requested.caveats, granted.caveats)) {
    return false;
  }
  return true;
}
function recapCaveatsEqual(left, right) {
  return canonicalizeRecapCaveats(left) === canonicalizeRecapCaveats(right);
}
function canonicalizeRecapCaveats(caveats) {
  const canonicalize = (value) => {
    if (value === null || typeof value === "boolean" || typeof value === "string") {
      return JSON.stringify(value);
    }
    if (typeof value === "number") {
      if (Number.isFinite(value)) return JSON.stringify(value);
      throw new Error("ReCap caveats must contain only JSON values.");
    }
    if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
    if (typeof value === "object") {
      const object = value;
      const prototype = Object.getPrototypeOf(object);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new Error("ReCap caveats must contain only JSON values.");
      }
      return `{${Object.keys(object).sort().map(
        (key) => `${JSON.stringify(key)}:${canonicalize(object[key])}`
      ).join(",")}}`;
    }
    throw new Error("ReCap caveats must contain only JSON values.");
  };
  const branches = (caveats ?? []).map(canonicalize).sort();
  if (branches.length === 0 || branches.length === 1 && branches[0] === "{}") {
    return "[]";
  }
  return `[${branches.join(",")}]`;
}
var EXPLICIT_ONLY_ACTIONS = {
  "tinycloud.kv/sync": true,
  "tinycloud.kv/retain": true
};
function isExplicitOnlyAction(action) {
  return Object.prototype.hasOwnProperty.call(EXPLICIT_ONLY_ACTIONS, action);
}
function actionContains(grantedAction, requestedAction) {
  if (grantedAction === requestedAction) return true;
  if (isExplicitOnlyAction(requestedAction)) return false;
  if (grantedAction === "*") return true;
  if (!grantedAction.endsWith("/*")) return false;
  const service = grantedAction.slice(0, -2);
  return requestedAction === service || requestedAction.startsWith(`${service}/`);
}
function pathContains(grantedPath, requestedPath) {
  if (grantedPath === "" || grantedPath === "/") {
    return true;
  }
  if (grantedPath.endsWith("/")) {
    return requestedPath.startsWith(grantedPath);
  }
  return requestedPath === grantedPath;
}
function cloneEntry(entry) {
  return {
    service: entry.service,
    ...entry.space !== void 0 ? { space: entry.space } : {},
    path: entry.path,
    actions: [...entry.actions],
    ...entry.caveats !== void 0 ? { caveats: JSON.parse(JSON.stringify(entry.caveats)) } : {},
    ...entry.skipPrefix !== void 0 ? { skipPrefix: entry.skipPrefix } : {},
    ...entry.expiry !== void 0 ? { expiry: entry.expiry } : {}
  };
}

// src/lib/permissions.ts
function isCompatiblePermissionRequestArtifact(value) {
  return isPermissionRequestArtifact(value) || isNodeSdkAuthRequestArtifact(value);
}
function isNodeSdkAuthRequestArtifact(value) {
  if (value === null || typeof value !== "object") return false;
  const candidate = value;
  return candidate.kind === "tinycloud.auth.request" && candidate.version === 1 && typeof candidate.requestId === "string" && Array.isArray(candidate.requested);
}
function additionalDelegationsPath(profile) {
  return sharedAdditionalDelegationsPath(profile);
}
function permissionRequestsPath(profile) {
  return sharedAuthRequestsPath(profile);
}
function grantHistoryPath(profile) {
  return join(profilePath(profile), "auth-grants.jsonl");
}
function localGrantArtifactsPath(profile) {
  return join(profilePath(profile), "auth-grant-artifacts.json");
}
function createPermissionRequestArtifact(params) {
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
      cwd: params.cwd ?? process.cwd()
    }
  });
}
function didWithoutFragment(did) {
  const fragment = did.indexOf("#");
  return fragment === -1 ? did : did.slice(0, fragment);
}
async function loadLocalGrantArtifacts(profile) {
  return withPinnedProfileDirectory(profile, async (directory) => {
    if (!directory) return [];
    const path = localGrantArtifactsPath(profile);
    if (!await fileExists(path)) return [];
    let parsed;
    try {
      parsed = JSON.parse(await readFile(path, "utf8"));
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const records = parsed;
    return records.filter((value) => {
      if (value === null || typeof value !== "object" || !("delegationCid" in value) || typeof value.delegationCid !== "string" || !("delegation" in value) || value.delegation === null || typeof value.delegation !== "object") return false;
      const delegation = value.delegation;
      if (!("cid" in delegation) || delegation.cid !== value.delegationCid || !("delegationHeader" in delegation) || delegation.delegationHeader === null || typeof delegation.delegationHeader !== "object") return false;
      const header = delegation.delegationHeader;
      return "Authorization" in header && typeof header.Authorization === "string";
    });
  });
}
async function appendLocalGrantArtifact(profile, delegation) {
  await withProfileLock(profile, async () => {
    await ProfileManager.ensureProfileDir(profile);
    await refuseWriteToDeletedProfile(profile);
    const records = await loadLocalGrantArtifacts(profile);
    if (records.some((record) => record.delegationCid === delegation.cid)) return;
    await writeJsonAtomic(localGrantArtifactsPath(profile), [
      ...records,
      { delegationCid: delegation.cid, delegation }
    ]);
  });
}
async function appendAdditionalDelegations(profile, entries) {
  const { mergeDelegationsWithoutRequest } = await import("@tinycloud/operations/delegation-binding");
  await updateProfileStore(profile, "additional-delegations", (stored) => ({
    records: mergeDelegationsWithoutRequest(stored, entries.map((entry) => ({ ...entry }))),
    result: void 0
  }));
}
async function appendAdditionalDelegation(profile, entry) {
  await appendAdditionalDelegations(profile, [entry]);
}
async function appendAdditionalDelegationIfUnexpired(profile, entry, expiresAt) {
  let accepted = true;
  await withProfileLock(profile, async () => {
    const before = await loadAdditionalDelegations(profile);
    await appendAdditionalDelegation(profile, entry);
    if (expiresAt !== void 0 && expiresAt.getTime() <= Date.now()) {
      await writeSharedRecords(profile, "additional-delegations", before);
      accepted = false;
    }
  });
  return accepted;
}
async function removeStoredDelegations(profile, cid) {
  return updateProfileStore(profile, "additional-delegations", (records) => {
    const remaining = records.filter((entry) => {
      if (entry === null || typeof entry !== "object" || !("delegation" in entry)) return true;
      const delegation = entry.delegation;
      return delegation === null || typeof delegation !== "object" || !("cid" in delegation) || delegation.cid !== cid;
    });
    const removed = records.length - remaining.length;
    if (removed === 0) {
      throw new CLIError("GRANT_NOT_FOUND", `No stored grant with CID ${cid} exists for this profile.`, ExitCode.NOT_FOUND);
    }
    return { records: remaining, result: removed };
  });
}
async function loadPermissionRequestArtifacts(profile) {
  const raw = await readAuthRequests(profile);
  return raw.filter(isCompatiblePermissionRequestArtifact);
}
async function savePermissionRequestArtifacts(profile, entries) {
  await replaceSharedRecords(profile, "auth-requests", entries);
}
async function appendPermissionRequestArtifact(profile, artifact) {
  await withProfileLock(profile, async () => {
    const existing = (await readAuthRequests(profile)).filter(isCompatiblePermissionRequestArtifact);
    const next = existing.filter((item) => item.requestId !== artifact.requestId);
    next.push(artifact);
    await writeSharedRecords(profile, "auth-requests", next);
  });
}
async function replaceSharedRecords(profile, store, entries) {
  await withProfileLock(profile, () => writeSharedRecords(profile, store, entries));
}
async function writeSharedRecords(profile, store, entries) {
  await refuseWriteToDeletedProfile(profile);
  const path = store === "additional-delegations" ? additionalDelegationsPath(profile) : permissionRequestsPath(profile);
  await writeJsonAtomic(path, entries);
  await writeJsonAtomic(profileStoreMetadataPath(profile, store), { formatVersion: 1 });
}
async function getPermissionRequestArtifact(profile, requestId) {
  const existing = await loadPermissionRequestArtifacts(profile);
  return existing.find((item) => item.requestId === requestId) ?? null;
}
async function getLastPermissionRequestArtifact(profile) {
  const existing = await loadPermissionRequestArtifacts(profile);
  return existing.at(-1) ?? null;
}
async function replayAdditionalDelegations(node, profile, options) {
  const { operationSpaceResolver, replayProfileDelegations } = await import("@tinycloud/operations/delegation-binding");
  const { warnings } = await replayProfileDelegations(profile, node, {
    host: options.host,
    migrate: options.migrate,
    resolveSpace: operationSpaceResolver(node, options.ownerSpace)
  });
  return warnings;
}
function storedAdditionalDelegation(delegation, permissions) {
  return { delegation, permissions };
}
async function cliGrantRecord(node, delegation, permissions, host) {
  const { bindCliGrant } = await import("@tinycloud/operations/delegation-binding");
  return bindCliGrant(
    node,
    storedAdditionalDelegation(delegation, permissions),
    host
  );
}
async function appendGrantHistory(profile, entry) {
  await withProfileLock(profile, async () => {
    await ProfileManager.ensureProfileDir(profile);
    await refuseWriteToDeletedProfile(profile);
    const line = JSON.stringify({
      ts: (/* @__PURE__ */ new Date()).toISOString(),
      profile,
      ...entry
    }) + "\n";
    const path = grantHistoryPath(profile);
    await appendFile(path, line, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
    await chmod(path, PRIVATE_FILE_MODE);
  });
}
async function readGrantHistory(profile) {
  return withPinnedProfileDirectory(profile, async (directory) => {
    if (!directory) return [];
    const path = grantHistoryPath(profile);
    if (!await fileExists(path)) return [];
    const raw = await readFile(path, "utf8");
    return raw.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line));
  });
}
async function parseCapSpec(spec, profile, options = {}) {
  const firstColon = spec.indexOf(":");
  const lastColon = spec.lastIndexOf(":");
  if (firstColon <= 0 || lastColon <= firstColon) {
    throw new CLIError(
      "INVALID_CAP",
      `Invalid --cap "${spec}". Expected tinycloud.<service>:<space>:<path>:<actions-csv>.`,
      ExitCode.USAGE_ERROR
    );
  }
  const service = normalizeService(spec.slice(0, firstColon));
  const actionsCsv = spec.slice(lastColon + 1);
  const spaceAndPath = spec.slice(firstColon + 1, lastColon);
  const { space, path } = splitSpaceAndPath(spaceAndPath);
  const actions = expandActionShortNames(
    service,
    actionsCsv.split(",").map((action) => action.trim()).filter(Boolean)
  );
  if (actions.length === 0) {
    throw new CLIError("INVALID_CAP", `Capability "${spec}" has no actions.`, ExitCode.USAGE_ERROR);
  }
  return (await resolvePermissionSpaces([
    { service, space, path, actions }
  ], profile, options))[0];
}
async function loadPermissionRequest(source, profile, options = {}) {
  const raw = JSON.parse(await readFile(source, "utf8"));
  if (!Array.isArray(raw.permissions)) {
    throw new CLIError(
      "INVALID_PERMISSION_REQUEST",
      `Permission request ${source} must contain { "permissions": [...] }.`,
      ExitCode.USAGE_ERROR
    );
  }
  return resolvePermissionSpaces(raw.permissions, profile, options);
}
async function manifestDeclaresSecrets(source) {
  const manifest = JSON.parse(await loadManifestText(source));
  return manifest.secrets !== void 0;
}
async function loadManifestPermissions(source, profile, options = {}) {
  const raw = await loadManifestText(source);
  const manifest = JSON.parse(raw);
  const secrets = options.secrets ?? "include";
  if (secrets === "only" && manifest.secrets === void 0) {
    throw new CLIError("NO_MANIFEST_SECRETS", "This manifest declares no secrets to request.", ExitCode.USAGE_ERROR);
  }
  if (options.device && source === SHARE_PUBLISHING_MANIFEST_REF && Array.isArray(manifest.permissions)) {
    manifest.permissions = manifest.permissions.filter((entry) => !(entry !== null && typeof entry === "object" && normalizeService(String(entry.service ?? "")) === "tinycloud.encryption"));
  }
  if (Array.isArray(manifest.permissions)) assertNoCaveatLimits(manifest.permissions);
  if (options.device && typeof manifest.app_id === "string") {
    const refused = manifest.secrets !== void 0 && secrets !== "exclude" || manifest.space === "secrets" || typeof manifest.space === "string" && manifest.space.endsWith(":secrets") ? "secrets" : deviceRefusal(appManifestEntries(manifest));
    if (refused !== void 0) {
      throw new CLIError("DEVICE_AUTH_UNSUPPORTED_SCOPE", deviceRefusalMessage(refused, DEVICE_MANIFEST_NEXT), ExitCode.USAGE_ERROR);
    }
  }
  if (typeof manifest.id === "string") {
    const ownerDid = secrets !== "exclude" && manifestReadsSecrets(manifest) ? await defaultSecretsOwner(profile, options.ownerDid) : void 0;
    const resolved = resolveManifest(
      manifest,
      ownerDid === void 0 ? {} : { ownerDid }
    );
    let resources = resolved.resources;
    if (secrets !== "include" && manifest.secrets !== void 0) {
      const { secrets: _secrets, ...rest } = manifest;
      const general = resolveManifest(rest).resources;
      const generalKeys = new Set(general.map((entry) => JSON.stringify(entry)));
      resources = secrets === "exclude" ? general : resources.filter((entry) => !generalKeys.has(JSON.stringify(entry)));
    }
    const refused = options.device ? deviceRefusal(resources) : void 0;
    if (refused !== void 0) {
      throw new CLIError("DEVICE_AUTH_UNSUPPORTED_SCOPE", deviceRefusalMessage(refused, DEVICE_MANIFEST_NEXT), ExitCode.USAGE_ERROR);
    }
    assertEntryLifetimes(resources);
    return resolvePermissionSpaces(resources, profile, options);
  }
  if (typeof manifest.app_id === "string") {
    const permissions = secrets === "only" ? [] : appManifestEntries(manifest);
    if (secrets !== "exclude") permissions.push(...await secretPermissionsFromAppManifest(manifest, profile, options.ownerDid));
    assertEntryLifetimes(permissions);
    return resolvePermissionSpaces(permissions, profile, options);
  }
  throw new CLIError(
    "INVALID_MANIFEST",
    'Manifest must contain either SDK field "id" or app manifest field "app_id".',
    ExitCode.USAGE_ERROR
  );
}
var DEVICE_MANIFEST_NEXT = "Use browser or --paste login for this manifest.";
function appManifestEntries(manifest) {
  return (manifest.permissions ?? []).filter((entry) => entry !== null && typeof entry === "object").map((entry) => appManifestEntry(entry, manifest));
}
function appManifestPath(entry, appId) {
  const skip = entry.skipPrefix === true || normalizeService(entry.service) === ENCRYPTION_PERMISSION_SERVICE;
  if (!skip && appId === "") {
    throw new CLIError("INVALID_MANIFEST", "Manifest app_id must not be empty.", ExitCode.USAGE_ERROR);
  }
  return applyPrefix(appId, entry.path ?? "", skip);
}
function appManifestEntry(entry, manifest) {
  const service = normalizeService(String(entry.service ?? ""));
  const path = String(entry.path ?? "");
  const actions = expandActionShortNames(service, Array.isArray(entry.actions) ? entry.actions.map(String) : []);
  const lifetime = entry.expiry === void 0 ? {} : { expiryMs: manifestEntryExpiryMs(entry.expiry) };
  if (isRawEncryptionPermission({ service, path })) {
    return { service, space: ENCRYPTION_MANIFEST_SPACE, ...rawEncryptionEntry(path, actions), ...lifetime };
  }
  const encryption = service === ENCRYPTION_PERMISSION_SERVICE;
  const ownSpace = encryption && typeof entry.space === "string" ? entry.space : void 0;
  return {
    service,
    space: ownSpace ?? String(manifest.space ?? "applications"),
    path: appManifestPath({ service, path, skipPrefix: entry.skipPrefix === true }, manifest.app_id),
    actions,
    ...Array.isArray(entry.caveats) ? { caveats: entry.caveats } : {},
    ...lifetime
  };
}
function manifestEntryExpiryMs(expiry) {
  try {
    return parseExpiry(expiry);
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    throw new CLIError("INVALID_MANIFEST", `Manifest permission ${error.message}.`, ExitCode.USAGE_ERROR);
  }
}
function rawEncryptionEntry(path, actions) {
  const slash = path.indexOf("/");
  const rest = slash === -1 ? "" : path.slice(slash);
  if (rest === "" || /^\/share\/(?:[0-9a-f]{32})?$/.test(rest)) return { path, actions };
  try {
    const [entry] = expandPermissionEntry({ service: ENCRYPTION_PERMISSION_SERVICE, path, actions, skipPrefix: true });
    return { path: entry.path, actions: entry.actions };
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    throw new CLIError("INVALID_MANIFEST", `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${error.message}.`, ExitCode.USAGE_ERROR);
  }
}
async function secretPermissionsFromAppManifest(manifest, profile, requestedOwner) {
  if (manifest.secrets === void 0) {
    return [];
  }
  const resolved = resolveManifest({
    app_id: String(manifest.app_id),
    name: typeof manifest.name === "string" ? manifest.name : String(manifest.app_id),
    defaults: false,
    prefix: "",
    secrets: manifest.secrets
  });
  const permissions = resolved.resources.filter(
    (resource) => resource.service === "tinycloud.kv" && resource.space === "secrets" && resource.path.startsWith("vault/secrets/")
  );
  const reads = permissions.filter((permission) => permission.actions.includes("tinycloud.kv/get"));
  if (reads.length > 0) {
    const network = await defaultSecretsNetworkId(profile, requestedOwner);
    const keys = reads.flatMap((permission) => secretKeyResourceForVaultPath(network, permission.path) ?? []);
    for (const path of [network, ...new Set(keys)]) {
      permissions.push({
        service: ENCRYPTION_PERMISSION_SERVICE,
        space: ENCRYPTION_MANIFEST_SPACE,
        path,
        actions: ["tinycloud.encryption/decrypt"]
      });
    }
  }
  return permissions;
}
async function defaultSecretsNetworkId(profileName, requestedOwner) {
  return `urn:tinycloud:encryption:${await defaultSecretsOwner(profileName, requestedOwner)}:default`;
}
async function defaultSecretsOwner(profileName, requestedOwner) {
  const profile = await ProfileManager.getProfile(profileName);
  const requested = requestedOwner === void 0 ? void 0 : canonicalOwnerDid(requestedOwner.split("#")[0]);
  const resolution = resolveSecretsOwner({
    local: isLocalOwnerProfile(profile),
    posture: resolveProfilePosture(profile),
    ...profile.ownerDid === void 0 ? {} : { ownerDid: profile.ownerDid.split("#")[0] },
    ...profile.did === void 0 ? {} : { principalDid: profile.did.split("#")[0] },
    ...profile.spaceId === void 0 ? {} : { space: profile.spaceId }
  }, requested);
  if (!resolution.ok) {
    throw resolution.code === "OWNER_MISMATCH" ? new CLIError(
      "OWNER_MISMATCH",
      `--owner does not match the secrets owner of profile "${profileName}". ${resolution.message}`,
      ExitCode.USAGE_ERROR
    ) : new CLIError(
      "OWNER_DID_UNKNOWN",
      `Cannot determine the secrets owner for profile "${profileName}". Pass --owner did:pkh:eip155:CHAIN:ADDRESS with --manifest.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  return resolution.owner;
}
function manifestReadsSecrets(manifest) {
  if (manifest.secrets === void 0) return false;
  const id = String(manifest.id ?? manifest.app_id);
  return resolveManifest({
    app_id: id,
    name: typeof manifest.name === "string" ? manifest.name : id,
    defaults: false,
    prefix: "",
    secrets: manifest.secrets
  }).resources.some((resource) => resource.service === "tinycloud.kv" && resource.path.startsWith("vault/secrets/") && resource.actions.includes("tinycloud.kv/get"));
}
function diffPermissions(requested, granted) {
  return isCapabilitySubset(requested, granted).missing;
}
async function resolvePermissionSpaces(entries, profile, options = {}) {
  const profileConfig = await ProfileManager.getProfile(profile);
  const allowLogicalSpaces = options.allowLogicalSpaces === true || resolveProfilePosture(profileConfig) === "delegate-session";
  const resolved = [];
  for (const entry of entries) {
    const service = normalizeService(entry.service);
    const actions = expandActionShortNames(service, entry.actions);
    if (isRawEncryptionPermission({ service, path: entry.path })) {
      const { skipPrefix: _skipPrefix, ...raw } = entry;
      const checked = isSecretsKeyResource(entry.path) || isBiometricsKeyResource(entry.path) ? rawEncryptionEntry(entry.path, actions) : { path: entry.path, actions };
      resolved.push({ ...raw, service, space: ENCRYPTION_MANIFEST_SPACE, ...checked });
      continue;
    }
    if (isSharePublishingPrefixDecrypt({ ...entry, service, actions })) {
      resolved.push({ service, space: ENCRYPTION_MANIFEST_SPACE, path: `${await defaultSecretsNetworkId(profile, options.ownerDid)}/share/`, actions, ...entryLifetimeOf(entry) });
      continue;
    }
    if (isDeviceDefaultDecrypt({ ...entry, service, actions })) {
      if (options.device) {
        resolved.push({ service, space: "default", path: "", actions, ...entryLifetimeOf(entry) });
        continue;
      }
      resolved.push({ service, space: ENCRYPTION_MANIFEST_SPACE, path: await defaultSecretsNetworkId(profile, options.ownerDid), actions, ...entryLifetimeOf(entry) });
      continue;
    }
    let space;
    try {
      space = await resolveSpaceUri(entry.space, profile) ?? entry.space;
    } catch (error) {
      if (!allowLogicalSpaces || entry.space.startsWith("tinycloud:") || !(error instanceof CLIError) || error.code !== "ADDRESS_UNKNOWN") {
        throw error;
      }
      space = entry.space;
    }
    resolved.push({
      ...entry,
      service,
      space,
      actions
    });
  }
  return resolved;
}
async function loadManifestText(source) {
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
function normalizeService(service) {
  if (!service) {
    throw new CLIError("INVALID_CAP", "Capability service is required.", ExitCode.USAGE_ERROR);
  }
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}
function splitSpaceAndPath(input) {
  if (input.startsWith("tinycloud:")) {
    const parts = input.split(":");
    if (parts.length < 7) {
      throw new CLIError(
        "INVALID_CAP",
        `Full tinycloud space specs must include a path after the space URI.`,
        ExitCode.USAGE_ERROR
      );
    }
    return {
      space: parts.slice(0, 6).join(":"),
      path: parts.slice(6).join(":")
    };
  }
  const colon = input.indexOf(":");
  if (colon <= 0) {
    throw new CLIError(
      "INVALID_CAP",
      `Capability must include both space and path.`,
      ExitCode.USAGE_ERROR
    );
  }
  return {
    space: input.slice(0, colon),
    path: input.slice(colon + 1)
  };
}

export {
  isBotHistoryScope,
  secretKeyResourceForVaultPath,
  secretKeyResource,
  unreadableSecretNote,
  isOverlongStoredScope,
  isPermissionRequestArtifact,
  isCompatiblePermissionRequestArtifact,
  additionalDelegationsPath,
  permissionRequestsPath,
  grantHistoryPath,
  localGrantArtifactsPath,
  createPermissionRequestArtifact,
  loadLocalGrantArtifacts,
  appendLocalGrantArtifact,
  appendAdditionalDelegations,
  appendAdditionalDelegation,
  appendAdditionalDelegationIfUnexpired,
  removeStoredDelegations,
  loadPermissionRequestArtifacts,
  savePermissionRequestArtifacts,
  appendPermissionRequestArtifact,
  getPermissionRequestArtifact,
  getLastPermissionRequestArtifact,
  replayAdditionalDelegations,
  storedAdditionalDelegation,
  cliGrantRecord,
  appendGrantHistory,
  readGrantHistory,
  parseCapSpec,
  loadPermissionRequest,
  manifestDeclaresSecrets,
  loadManifestPermissions,
  appManifestPath,
  diffPermissions,
  resolvePermissionSpaces
};
//# sourceMappingURL=chunk-7RQFDTX7.js.map