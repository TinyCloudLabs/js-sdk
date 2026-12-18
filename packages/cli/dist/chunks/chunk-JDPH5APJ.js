import {
  assertNoCaveatLimits,
  canonicalOwnerDid
} from "./chunk-GIZJLF4H.js";
import {
  DEFAULT_MANIFEST_SPACE,
  ENCRYPTION_MANIFEST_SPACE,
  ENCRYPTION_PERMISSION_SERVICE,
  ManifestValidationError,
  VAULT_PERMISSION_SERVICE,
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
  resolveManifest
} from "./chunk-6COTSKJC.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import {
  SHARE_PUBLISHING_MANIFEST,
  SHARE_PUBLISHING_MANIFEST_REF
} from "./chunk-3U543KD5.js";
import {
  resolveSpaceUri
} from "./chunk-4IBV72IJ.js";
import {
  ProfileManager,
  resolveProfileOperatorType,
  resolveProfilePosture
} from "./chunk-XLUMH3FV.js";
import {
  PRIVATE_FILE_MODE,
  fileExists
} from "./chunk-RZA2BIBK.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/lib/permissions.ts
import { appendFile, chmod, readFile as readFile2 } from "fs/promises";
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
import { parseNetworkId } from "@tinycloud/sdk-services";
import { DELEGABLE_KEY_ABILITIES, parseEncryptionResource as parseEncryptionResource2 } from "@tinycloud/sdk-services/encryption/resource";

// src/lib/secret-keys.ts
import { BOT_HISTORY_KEY_PATH, MAX_SECRET_SCOPE_LENGTH, parseSecretCatalogKey, SECRET_SCOPE_RE, secretKeyPath } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
function isBotHistoryScope(scope) {
  return BOT_HISTORY_KEY_PATH.startsWith(`secrets/scoped/${scope}/`);
}
var VAULT_PREFIX = "vault/secrets/";
function secretKeyPathForVaultPath(vaultPath) {
  if (!vaultPath.startsWith(VAULT_PREFIX)) return void 0;
  const parsed = parseSecretCatalogKey(vaultPath.slice(VAULT_PREFIX.length));
  if (parsed === void 0) return void 0;
  try {
    return secretKeyPath(parsed.name, parsed.scope);
  } catch {
    return void 0;
  }
}
function secretKeyResourceForVaultPath(networkId, vaultPath) {
  const keyPath = secretKeyPathForVaultPath(vaultPath);
  if (keyPath === void 0) return void 0;
  try {
    const network = parseEncryptionResource(networkId);
    if (network.kind !== "network") return void 0;
    return formatKeyResource(network.networkId, keyPath);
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

// src/lib/manifest-secret-hints.ts
import { readFile } from "fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var DEFAULT_NETWORK_ROOT_RE = /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}:default$/;
function normalizeServiceName(service) {
  if (!service) return "";
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}
function isSecretsSpace(space) {
  return typeof space === "string" && (space === "secrets" || space.endsWith(":secrets"));
}
function isVaultPath(rawPath) {
  const normalized = rawPath.replace(/^\/+/, "");
  return normalized === "vault" || normalized.startsWith("vault/");
}
function parseVaultSecretPath(rawPath) {
  const normalized = rawPath.startsWith("/") ? rawPath.slice(1) : rawPath;
  if (normalized === "vault/secrets") return { isVaultSecrets: true };
  if (!normalized.startsWith("vault/secrets/")) return { isVaultSecrets: false };
  const rest = normalized.slice("vault/secrets/".length);
  if (rest.length === 0 || rest.endsWith("/")) return { isVaultSecrets: true };
  if (rest.startsWith("scoped/")) {
    const parts = rest.slice("scoped/".length).split("/");
    if (parts.length === 2 && parts[0].length > 0 && parts[1].length > 0) {
      return { isVaultSecrets: true, scope: parts[0], name: parts[1] };
    }
    return { isVaultSecrets: true };
  }
  if (!rest.includes("/")) return { isVaultSecrets: true, name: rest };
  return { isVaultSecrets: true };
}
function shortSecretActions(actions) {
  if (!actions || actions.length === 0) return ["get"];
  const mapped = [];
  for (const action of actions) {
    const normalized = action.startsWith("tinycloud.kv/") ? action.slice("tinycloud.kv/".length) : action;
    const short = normalized === "read" ? "get" : normalized === "write" ? "put" : normalized === "delete" ? "del" : normalized;
    if ((short === "get" || short === "put" || short === "del" || short === "list" || short === "metadata") && !mapped.includes(short)) {
      mapped.push(short);
    }
  }
  return mapped.length > 0 ? mapped : ["get"];
}
function secretsShorthandSnippet(parsed, actions) {
  const secretName = parsed.name ?? "<NAME>";
  const spec = {
    ...parsed.scope ? { scope: parsed.scope } : {},
    actions: shortSecretActions(actions)
  };
  return JSON.stringify({ secrets: { [secretName]: spec } });
}
function prefixedVaultSecretsError(path, effectivePrefix, actions) {
  const parsed = parseVaultSecretPath(path);
  const guidance = parsed.name !== void 0 ? `Declare the secret in the manifest "secrets" block instead (${secretsShorthandSnippet(parsed, actions)}) and request it with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`, or set "skipPrefix": true on the entry if you need an explicit KV permission.` : `Set "skipPrefix": true on the entry (or "prefix": "" on the manifest) if you need an explicit secrets prefix permission, or declare named secrets in the manifest "secrets" block and request them with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`.`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest permission path ${JSON.stringify(path)} in the secrets space would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, which cannot match any secret. ${guidance}`,
    ExitCode.USAGE_ERROR
  );
}
function doublePrefixedVaultServiceError(path, appliedPrefix, space, actions) {
  const normalized = path.replace(/^\/+/, "");
  const suggestedPath = normalized === "vault" ? "" : normalized.replace(/^vault\//, "");
  const resultingPath = appliedPrefix ? `vault/${appliedPrefix}/${normalized}` : `vault/${normalized}`;
  if (parseVaultSecretPath(path).isVaultSecrets) {
    const parsed = parseVaultSecretPath(path);
    const spaceNote = space !== void 0 && !isSecretsSpace(space) ? ` Note: secrets also live in "space": "secrets" (resolved space here is ${JSON.stringify(space)}).` : "";
    const advice = parsed.name !== void 0 ? `Declare the secret in the manifest "secrets" block instead (${secretsShorthandSnippet(parsed, actions)}) and request it with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`, drop the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} with "skipPrefix": true or manifest "prefix": ""), or switch to "service": "tinycloud.kv" on ${JSON.stringify(normalized)} with "skipPrefix": true (or "prefix": "").` : `Drop the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} with "skipPrefix": true or manifest "prefix": ""), switch to "service": "tinycloud.kv" on ${JSON.stringify(normalized)} with "skipPrefix": true (or "prefix": ""), or declare named secrets in the manifest "secrets" block.`;
    return new CLIError(
      "INVALID_MANIFEST",
      `Manifest vault permission path ${JSON.stringify(path)} already starts with "vault/", which "tinycloud.vault" prepends automatically (producing ${JSON.stringify(resultingPath)}). ${advice}${spaceNote}`,
      ExitCode.USAGE_ERROR
    );
  }
  const fixedVaultTarget = appliedPrefix ? `vault/${appliedPrefix}/${suggestedPath}` : `vault/${suggestedPath}`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest vault permission path ${JSON.stringify(path)} already starts with "vault/", which "tinycloud.vault" prepends automatically (producing ${JSON.stringify(resultingPath)}). Remove the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} for ${JSON.stringify(fixedVaultTarget)}), switch to "service": "tinycloud.kv" with "skipPrefix": true (or "prefix": "") to target top-level ${JSON.stringify(normalized)}, or use the manifest "secrets" block for secrets.`,
    ExitCode.USAGE_ERROR
  );
}
function prefixedVaultPathError(path, effectivePrefix, space, actions) {
  if (parseVaultSecretPath(path).isVaultSecrets) {
    const base = prefixedVaultSecretsError(path, effectivePrefix, actions);
    if (space !== void 0 && !isSecretsSpace(space)) {
      return new CLIError(
        base.code,
        `${base.message} Note: secrets also live in "space": "secrets" (resolved space here is ${JSON.stringify(space)}).`,
        base.exitCode
      );
    }
    return base;
  }
  const normalized = path.replace(/^\/+/, "");
  const prefixed = `${effectivePrefix}/${normalized}`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest KV permission path ${JSON.stringify(path)} would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, producing ${JSON.stringify(prefixed)} instead of DataVault's top-level "vault/" namespace. Set "skipPrefix": true on the entry (or "prefix": "" on the manifest) to target top-level "vault/...", use "service": "tinycloud.vault" for an app-prefixed vault path ("vault/${effectivePrefix}/..."), or use the manifest "secrets" block for secrets.`,
    ExitCode.USAGE_ERROR
  );
}
async function readManifestText(source) {
  if (source === SHARE_PUBLISHING_MANIFEST_REF) {
    return JSON.stringify(SHARE_PUBLISHING_MANIFEST);
  }
  if (source.startsWith("base64:")) {
    return Buffer.from(source.slice("base64:".length), "base64").toString("utf8");
  }
  if (await fileExists(source)) {
    return readFile(source, "utf8");
  }
  const decoded = Buffer.from(source, "base64").toString("utf8");
  JSON.parse(decoded);
  return decoded;
}
async function manifestBroadSecretDecryptNotice(source) {
  try {
    const manifest = JSON.parse(await readManifestText(source));
    return broadSecretDecryptNoticeFromManifest(manifest);
  } catch {
    return void 0;
  }
}
function isSecretReadAction(action) {
  if (action === "*" || action.endsWith("/*")) return true;
  const slash = action.lastIndexOf("/");
  const short = slash === -1 ? action : action.slice(slash + 1);
  return short === "get" || short === "read" || short === "head";
}
function broadSecretDecryptNoticeFromManifest(manifest) {
  if (!Array.isArray(manifest.permissions)) return void 0;
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  let hasBroadDefaultDecrypt = false;
  let namedSecretRead;
  for (const raw of manifest.permissions) {
    if (raw === null || typeof raw !== "object") continue;
    const entry = raw;
    const service = normalizeServiceName(String(entry.service ?? ""));
    if (!service) continue;
    const path = String(entry.path ?? "");
    const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
    const actions = expandActionShortNames(service, rawActions);
    if (service === ENCRYPTION_PERMISSION_SERVICE && actions.some((action) => action.endsWith("/decrypt") || action.endsWith("/*") || action === "*")) {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      if (DEFAULT_NETWORK_ROOT_RE.test(path) || path === "" && entrySpace === "default") {
        hasBroadDefaultDecrypt = true;
      }
      continue;
    }
    if (service === "tinycloud.kv" || service === "tinycloud.vault") {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      const reads = actions.some(isSecretReadAction);
      if (isSecretsSpace(entrySpace) && reads && namedSecretRead === void 0) {
        const effectivePath = service === "tinycloud.vault" && !path.startsWith("vault/") && !path.startsWith("/vault/") ? `vault/${path.replace(/^\/+/, "")}` : path;
        const parsed = parseVaultSecretPath(effectivePath);
        if (parsed.name !== void 0) {
          namedSecretRead = { name: parsed.name, ...parsed.scope === void 0 ? {} : { scope: parsed.scope } };
        }
      }
    }
  }
  if (!hasBroadDefaultDecrypt || namedSecretRead === void 0) {
    return void 0;
  }
  const example = secretsShorthandSnippet(namedSecretRead, ["get"]);
  return `This manifest explicitly requests decrypt on the default encryption network alongside a named secret read. Use the manifest "secrets" block (${example}) with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\` to declare the secret read and include decrypt on that secret's own key (an SDK \`id\` manifest requests decrypt on that secret's own key only; an \`app_id\` manifest requests both that secret's own key and the \`:default\` network).`;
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
      parsed = JSON.parse(await readFile2(path, "utf8"));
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
    const raw = await readFile2(path, "utf8");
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
  const raw = JSON.parse(await readFile2(source, "utf8"));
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
    if (secrets !== "only") assertNoPrefixedVaultSecretEntries(manifest);
    const ownerDid = secrets !== "exclude" && manifestReadsSecrets(manifest) ? await defaultSecretsOwner(profile, options.ownerDid) : void 0;
    let resolved;
    let resources;
    try {
      resolved = resolveManifest(
        manifest,
        ownerDid === void 0 ? {} : { ownerDid }
      );
      resources = resolved.resources;
      if (secrets !== "include" && manifest.secrets !== void 0) {
        const { secrets: _secrets, ...rest } = manifest;
        const general = resolveManifest(rest).resources;
        const generalKeys = new Set(general.map((entry) => JSON.stringify(entry)));
        resources = secrets === "exclude" ? general : resources.filter((entry) => !generalKeys.has(JSON.stringify(entry)));
      }
    } catch (error) {
      if (!(error instanceof ManifestValidationError)) throw error;
      const hasEncryptInManifest = Array.isArray(manifest.permissions) && manifest.permissions.some((raw2) => {
        if (raw2 === null || typeof raw2 !== "object") return false;
        const entry = raw2;
        const rawService = typeof entry.service === "string" ? entry.service : "";
        const entryService = rawService ? normalizeService(rawService) : "";
        if (entryService !== ENCRYPTION_PERMISSION_SERVICE) return false;
        return Array.isArray(entry.actions) && hasEncryptAction(expandActionShortNames(entryService, entry.actions.map(String)));
      });
      const hint = /unknown (?:encryption|secret key) action/i.test(error.message) && (/encrypt/i.test(error.message) || hasEncryptInManifest) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError("INVALID_MANIFEST", `${error.message}${hint}`, ExitCode.USAGE_ERROR);
    }
    const refused = options.device ? deviceRefusal(resources) : void 0;
    if (refused !== void 0) {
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
    'Manifest must contain either SDK field "id" or app manifest field "app_id".',
    ExitCode.USAGE_ERROR
  );
}
var DEVICE_MANIFEST_NEXT = "Use browser or --paste login for this manifest.";
function manifestPrefixOption(manifest) {
  if (manifest.prefix === void 0) return void 0;
  if (typeof manifest.prefix !== "string") {
    throw new CLIError("INVALID_MANIFEST", "Manifest prefix must be a string.", ExitCode.USAGE_ERROR);
  }
  return manifest.prefix;
}
function assertVaultEntryPathAllowed(service, rawPath, effectivePrefix, skipPrefix, effectiveSpace, actions) {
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
function assertNoPrefixedVaultSecretEntries(manifest) {
  if (!Array.isArray(manifest.permissions)) return;
  const manifestPrefix = manifestPrefixOption(manifest);
  const fallbackPrefix = typeof manifest.app_id === "string" && manifest.app_id.length > 0 ? manifest.app_id : typeof manifest.id === "string" ? manifest.id : "";
  const effectivePrefix = manifestPrefix !== void 0 ? manifestPrefix : fallbackPrefix;
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  for (const raw of manifest.permissions) {
    if (raw === null || typeof raw !== "object") continue;
    const entry = raw;
    const service = normalizeService(String(entry.service ?? ""));
    const space = typeof entry.space === "string" ? entry.space : manifestSpace;
    const path = String(entry.path ?? "");
    const actions = Array.isArray(entry.actions) ? entry.actions.map(String) : void 0;
    assertVaultEntryPathAllowed(service, path, effectivePrefix, entry.skipPrefix === true, space, actions);
  }
}
function appManifestEntries(manifest) {
  return (manifest.permissions ?? []).filter((entry) => entry !== null && typeof entry === "object").flatMap((entry) => appManifestEntry(entry, manifest));
}
function appManifestPath(entry, appId, prefix, manifestSpace) {
  const service = normalizeService(entry.service);
  const skip = entry.skipPrefix === true || service === ENCRYPTION_PERMISSION_SERVICE;
  if (prefix !== void 0 && typeof prefix !== "string") {
    throw new CLIError("INVALID_MANIFEST", "Manifest prefix must be a string.", ExitCode.USAGE_ERROR);
  }
  if (!skip && prefix === void 0 && appId === "") {
    throw new CLIError("INVALID_MANIFEST", "Manifest app_id must not be empty.", ExitCode.USAGE_ERROR);
  }
  const effectivePrefix = prefix !== void 0 ? prefix : appId;
  const rawPath = entry.path ?? "";
  const effectiveSpace = typeof entry.space === "string" ? entry.space : manifestSpace;
  assertVaultEntryPathAllowed(service, rawPath, effectivePrefix, skip, effectiveSpace, entry.actions);
  return applyPrefix(effectivePrefix, rawPath, skip);
}
function expandVaultPermissionEntry(resolvedPath, rawActions, caveats) {
  try {
    return expandPermissionEntry({
      service: VAULT_PERMISSION_SERVICE,
      path: resolvedPath,
      actions: rawActions,
      skipPrefix: true,
      ...Array.isArray(caveats) ? { caveats } : {}
    }).map(({ skipPrefix: _skipPrefix, ...item }) => item);
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    throw new CLIError("INVALID_MANIFEST", error.message, ExitCode.USAGE_ERROR);
  }
}
function appManifestEntry(entry, manifest) {
  const service = normalizeService(String(entry.service ?? ""));
  const path = String(entry.path ?? "");
  const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
  const actions = expandActionShortNames(service, rawActions);
  if (isRawEncryptionPermission({ service, path })) {
    return [{ service, space: ENCRYPTION_MANIFEST_SPACE, ...validateRawEncryptionEntry(path, actions) }];
  }
  const encryption = service === ENCRYPTION_PERMISSION_SERVICE;
  const ownSpace = encryption && typeof entry.space === "string" ? entry.space : void 0;
  const manifestPrefix = manifestPrefixOption(manifest);
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  const targetSpace = ownSpace ?? manifestSpace;
  const resolvedPath = appManifestPath(
    {
      service,
      path,
      skipPrefix: entry.skipPrefix === true,
      actions
    },
    manifest.app_id,
    manifestPrefix,
    targetSpace
  );
  if (service === VAULT_PERMISSION_SERVICE) {
    return expandVaultPermissionEntry(resolvedPath, rawActions, entry.caveats).map((item) => ({ ...item, space: targetSpace }));
  }
  return [{
    service,
    space: targetSpace,
    path: resolvedPath,
    actions,
    ...Array.isArray(entry.caveats) ? { caveats: entry.caveats } : {}
  }];
}
function resolveAppPermissionForPreview(entry, appId, prefix, manifestSpace) {
  const service = normalizeService(entry.service);
  const rawPath = entry.path ?? "";
  const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
  if (isRawEncryptionPermission({ service, path: rawPath })) {
    const checked = validateRawEncryptionEntry(rawPath, rawActions);
    return [{ service, path: checked.path, actions: checked.actions }];
  }
  const ownSpace = service === ENCRYPTION_PERMISSION_SERVICE && typeof entry.space === "string" ? entry.space : void 0;
  const targetSpace = ownSpace ?? manifestSpace;
  if (service === ENCRYPTION_PERMISSION_SERVICE) {
    const actions = expandActionShortNames(service, rawActions);
    const candidate = {
      service,
      space: targetSpace,
      path: rawPath,
      actions,
      ...Array.isArray(entry.caveats) ? { caveats: entry.caveats } : {}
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
      ...entry.skipPrefix === void 0 ? {} : { skipPrefix: entry.skipPrefix },
      actions: rawActions
    },
    appId,
    prefix,
    targetSpace
  );
  if (service === VAULT_PERMISSION_SERVICE) {
    return expandVaultPermissionEntry(resolvedPath, rawActions, entry.caveats).map((item) => ({ service: item.service, path: item.path, actions: item.actions }));
  }
  return [{ service, path: resolvedPath, actions: expandActionShortNames(service, rawActions) }];
}
var ENCRYPT_PUBLIC_KEY_HINT = ` Encryption uses the public key without a permission grant; remove "encrypt" from actions (use "${ENCRYPTION_PERMISSION_SERVICE}/decrypt" for decryption).`;
function hasEncryptAction(actions) {
  return actions.some((action) => action === `${ENCRYPTION_PERMISSION_SERVICE}/encrypt` || action === "encrypt");
}
function rejectInvalidNonUrnEncryptionEntry(path, actions) {
  const expanded = expandActionShortNames(ENCRYPTION_PERMISSION_SERVICE, actions);
  const encryptHint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
  const invalidAction = expanded.find(
    (action) => action !== `${ENCRYPTION_PERMISSION_SERVICE}/decrypt` && action !== `${ENCRYPTION_PERMISSION_SERVICE}/network.create` && action !== `${ENCRYPTION_PERMISSION_SERVICE}/network.revoke`
  );
  if (invalidAction !== void 0) {
    throw new CLIError(
      "INVALID_MANIFEST",
      `Manifest encryption entry ${JSON.stringify(path)} is not allowed: unknown encryption action ${JSON.stringify(invalidAction)} and path must be a valid encryption network URN ("urn:tinycloud:encryption:<ownerDid>:<networkName>").${encryptHint}`,
      ExitCode.USAGE_ERROR
    );
  }
  throw new CLIError(
    "INVALID_MANIFEST",
    `Manifest encryption entry ${JSON.stringify(path)} must be a valid encryption network URN ("urn:tinycloud:encryption:<ownerDid>:<networkName>").`,
    ExitCode.USAGE_ERROR
  );
}
function validateRawEncryptionEntry(path, actions, options = {}) {
  const expanded = expandActionShortNames(ENCRYPTION_PERMISSION_SERVICE, actions);
  const slash = path.indexOf("/");
  const networkPart = slash === -1 ? path : path.slice(0, slash);
  const rest = slash === -1 ? "" : path.slice(slash);
  if (rest === "" || rest === "/share/") {
    if (expanded.length === 0) {
      const allowed = rest === "/share/" ? `"${ENCRYPTION_PERMISSION_SERVICE}/decrypt"` : `"${ENCRYPTION_PERMISSION_SERVICE}/decrypt", "${ENCRYPTION_PERMISSION_SERVICE}/network.create", or "${ENCRYPTION_PERMISSION_SERVICE}/network.revoke"`;
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include at least one allowed action (${allowed}).`,
        ExitCode.USAGE_ERROR
      );
    }
    try {
      const [entry] = expandPermissionEntry({
        service: ENCRYPTION_PERMISSION_SERVICE,
        path,
        actions: expanded,
        skipPrefix: true
      });
      return { path: entry.path, actions: entry.actions };
    } catch (error) {
      if (!(error instanceof ManifestValidationError)) throw error;
      const hint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${error.message}.${hint}`,
        ExitCode.USAGE_ERROR
      );
    }
  }
  if (/^\/share\/[0-9a-f]{32}$/.test(rest)) {
    if (expanded.length === 0) {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include "${ENCRYPTION_PERMISSION_SERVICE}/decrypt".`,
        ExitCode.USAGE_ERROR
      );
    }
    const invalid = expanded.filter((action) => action !== `${ENCRYPTION_PERMISSION_SERVICE}/decrypt`);
    if (invalid.length > 0) {
      const hint = hasEncryptAction(invalid) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} does not allow action ${JSON.stringify(invalid[0])}: share encryption entries only support "${ENCRYPTION_PERMISSION_SERVICE}/decrypt".${hint}`,
        ExitCode.USAGE_ERROR
      );
    }
    let parsedNetwork = null;
    try {
      parsedNetwork = parseNetworkId(networkPart);
    } catch {
      parsedNetwork = null;
    }
    if (!parsedNetwork || parsedNetwork.name !== "default") {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must be a valid default encryption network URN ("urn:tinycloud:encryption:<ownerDid>:default/share/<shareId>").`,
        ExitCode.USAGE_ERROR
      );
    }
    return { path, actions: [...new Set(expanded)] };
  }
  if (options.allowNamedKeyPaths === true && !isSecretsKeyResource(path) && !isBiometricsKeyResource(path) && !/^\/share(?:\/|$)/.test(rest)) {
    try {
      parseEncryptionResource2(path);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${detail}.`,
        ExitCode.USAGE_ERROR
      );
    }
    if (expanded.length === 0) {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include at least one allowed key action.`,
        ExitCode.USAGE_ERROR
      );
    }
    const invalid = expanded.filter((action) => !DELEGABLE_KEY_ABILITIES.includes(action));
    if (invalid.length > 0) {
      const hint = hasEncryptAction(invalid) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} does not allow action ${JSON.stringify(invalid[0])}: named key entries only support ${DELEGABLE_KEY_ABILITIES.join(", ")}.${hint}`,
        ExitCode.USAGE_ERROR
      );
    }
    return { path, actions: [...new Set(expanded)] };
  }
  try {
    const [entry] = expandPermissionEntry({ service: ENCRYPTION_PERMISSION_SERVICE, path, actions: expanded, skipPrefix: true });
    return { path: entry.path, actions: entry.actions };
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    const hint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
    throw new CLIError("INVALID_MANIFEST", `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${error.message}.${hint}`, ExitCode.USAGE_ERROR);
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
      const checked = validateRawEncryptionEntry(entry.path, actions, { allowNamedKeyPaths: true });
      resolved.push({ ...raw, service, space: ENCRYPTION_MANIFEST_SPACE, ...checked });
      continue;
    }
    if (isSharePublishingPrefixDecrypt({ ...entry, service, actions })) {
      resolved.push({ service, space: ENCRYPTION_MANIFEST_SPACE, path: `${await defaultSecretsNetworkId(profile, options.ownerDid)}/share/`, actions });
      continue;
    }
    if (isDeviceDefaultDecrypt({ ...entry, service, actions })) {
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
    return readFile2(source, "utf8");
  }
  try {
    const decoded = Buffer.from(source, "base64").toString("utf8");
    JSON.parse(decoded);
    return decoded;
  } catch {
    return readFile2(source, "utf8");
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
  secretKeyPathForVaultPath,
  secretKeyResourceForVaultPath,
  secretKeyResource,
  unreadableSecretNote,
  isOverlongStoredScope,
  manifestBroadSecretDecryptNotice,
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
  resolveAppPermissionForPreview,
  validateRawEncryptionEntry,
  diffPermissions,
  resolvePermissionSpaces
};
//# sourceMappingURL=chunk-JDPH5APJ.js.map