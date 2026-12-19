import type {
  PermissionEntry,
  RuntimeDelegationActivator,
  TinyCloudNode,
} from "@tinycloud/node-sdk";
import type { RegistryFallbackReason } from "@tinycloud/sdk-core";
import type { RegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";
import { CLI_NAME } from "./cli-name.js";
import * as nodeSdk from "@tinycloud/node-sdk";

import {
  type InvocationTarget,
  type OperationContext,
  type OperationWarning,
  type OperationRuntime,
  type OperationRuntimeRequirement,
  type RuntimeOperationContext,
} from "./contract.js";
import { canonicalizeCapabilities } from "./authority.js";
import { activationRoutingOperationError, operationError, type OperationError } from "./errors.js";
import { isLocalOwnerProfile, ownerSessionLacksProof, resolveInvocationProfile, resolvePosture, restoreStoredSession, type InvocationProfileResolution } from "./profile.js";
import { migrationRecovery, signInRecovery } from "./recovery.js";
import { operationSpaceResolver } from "./secrets.js";
import { OWNER_SESSION_EXPIRY_MS } from "./session-lifetime.js";
import {
  createProfileRegistryCacheStore,
  createProfileRegistrySequenceStore,
  currentNodeDestinationCheck,
  profilePath,
  readAdditionalDelegations,
  readJson,
  readProfile,
  readSession,
} from "./state.js";
import {
  bindingMigrationRecorded,
  replayProfileDelegations,
  replayStoredDelegationRecords,
  storedDelegationKind,
} from "./delegation-binding.js";

export type InvocationRuntimeResolution =
  | Readonly<{ ok: true; context: OperationContext }>
  | Readonly<{
    ok: false;
    context: RuntimeOperationContext["summary"];
    error: OperationError;
    warnings?: readonly OperationWarning[];
  }>;

interface StoredSession extends Record<string, unknown> {
  readonly delegationHeader?: unknown;
  readonly delegationCid?: unknown;
  readonly spaceId?: unknown;
  readonly jwk?: unknown;
  readonly verificationMethod?: unknown;
  readonly address?: unknown;
  readonly chainId?: unknown;
  readonly siwe?: unknown;
  readonly signature?: unknown;
  readonly tinycloudHosts?: unknown;
}

/**
 * Creates one authenticated runtime for an invocation. The selected profile
 * name is resolved once and every subsequent read is explicitly scoped to that
 * name; no failure path can choose a different profile.
 */
type AuthenticatedRuntimeResolution =
  | Readonly<{ ok: true; context: RuntimeOperationContext }>
  | Exclude<InvocationRuntimeResolution, Readonly<{ ok: true; context: OperationContext }>>;
function registryUrlForProfile(
  profile: Readonly<{ tinycloudRegistryUrl?: unknown }>,
): string | undefined {
  const envUrl = process.env.TC_REGISTRY_URL;
  if (typeof envUrl === "string" && envUrl.length > 0) return envUrl;
  const profileUrl = profile.tinycloudRegistryUrl;
  return typeof profileUrl === "string" && profileUrl.length > 0 ? profileUrl : undefined;
}

/** The caller's node check (withNodeDestinationCheck), as node-sdk config. */
function nodeDestinationOptions(): { acceptDestination?: (url: string) => boolean | Promise<boolean> } {
  const check = currentNodeDestinationCheck();
  return check === undefined ? {} : { acceptDestination: check };
}

export function createInvocationRuntime(
  target: InvocationTarget,
  requirement?: "authenticated",
  registryVerdictCache?: RegistryVerdictCache,
): Promise<AuthenticatedRuntimeResolution>;
export function createInvocationRuntime(
  target: InvocationTarget,
  requirement: "authenticated",
  registryVerdictCache?: RegistryVerdictCache,
): Promise<AuthenticatedRuntimeResolution>;
export function createInvocationRuntime(
  target: InvocationTarget,
  requirement: "restored",
  registryVerdictCache?: RegistryVerdictCache,
): Promise<AuthenticatedRuntimeResolution>;
export function createInvocationRuntime(
  target: InvocationTarget,
  requirement: "inspection",
  registryVerdictCache?: RegistryVerdictCache,
): Promise<InvocationRuntimeResolution>;
export function createInvocationRuntime(
  target: InvocationTarget,
  requirement: OperationRuntimeRequirement,
  registryVerdictCache?: RegistryVerdictCache,
  onAcceptedInvocation?: () => void,
): Promise<InvocationRuntimeResolution>;
export async function createInvocationRuntime(
  target: InvocationTarget,
  requirement: OperationRuntimeRequirement = "authenticated",
  registryVerdictCache?: RegistryVerdictCache,
  onAcceptedInvocation?: () => void,
): Promise<InvocationRuntimeResolution> {
  const resolved = await resolveInvocationProfile(target);
  if (!resolved.ok) {
    return {
      ok: false,
      context: unresolvedSummary(target),
      error: resolved.error,
    };
  }

  const summary = resolved.context;
  if (requirement === "inspection") {
    return { ok: true, context: { summary } };
  }
  if (requirement === "restored") {
    return createRestoredRuntime(target, resolved, registryVerdictCache);
  }

  const profileName = summary.profile;
  const warnings: OperationWarning[] = [];
  try {
    // Keep the value import namespace-shaped so projection modules remain
    // compatible with lightweight node-sdk test doubles.
    const {
      TinyCloudNode: TinyCloudNodeConstructor,
    } = nodeSdk;
    const explicitPrivateKeyOverride = typeof target.privateKey === "string";
    const [session, key] = explicitPrivateKeyOverride
      ? [null, null]
      : await Promise.all([
        readSession<StoredSession>(profileName),
        readJson<Record<string, unknown>>(`${profilePath(profileName)}/key.json`),
      ]);
    const profile = resolved.profile;
    const tinycloudRegistryUrl = registryUrlForProfile(profile);

    // The inspection summary and authenticated material are intentionally
    // separate reads. Fail closed if the profile changed posture between
    // them; otherwise local-owner-key could be authenticated under a stale
    // delegate-session summary and bypass the caller's posture policy.
    const actualPosture = resolvePosture(profile);
    if (!explicitPrivateKeyOverride && actualPosture !== summary.posture) {
      return failed(
        { ...summary, posture: actualPosture },
        operationError(
          "PROFILE_POSTURE_NOT_ALLOWED",
          "The selected profile changed posture during runtime resolution.",
        ),
      );
    }

    const privateKey = typeof target.privateKey === "string"
      ? target.privateKey
      : typeof profile.privateKey === "string"
      ? profile.privateKey
      : undefined;
    const selectedPosture = explicitPrivateKeyOverride || profile.authMethod === "local"
      ? "local-owner-key"
      : summary.posture;
    if (selectedPosture !== summary.posture && !explicitPrivateKeyOverride) {
      return failed(
        { ...summary, posture: selectedPosture },
        operationError(
          "PROFILE_POSTURE_NOT_ALLOWED",
          "The selected profile authentication material does not match its posture.",
        ),
      );
    }
    const node = new TinyCloudNodeConstructor({
      host: summary.host,
      registryCacheStore: createProfileRegistryCacheStore(profileName),
      registrySequenceStore: createProfileRegistrySequenceStore(profileName),
      registryVerdictCache,
      onRegistryFallback: (_message, reason) => collectRegistryFallbackWarning(warnings, reason),
      onAcceptedInvocation,
      ...nodeDestinationOptions(),
      ...(tinycloudRegistryUrl === undefined ? {} : { tinycloudRegistryUrl }),
      ...(privateKey === undefined ? {} : { privateKey, ...nodeSdk.ownerFullAccess() }),
      sessionExpirationMs: OWNER_SESSION_EXPIRY_MS,
    });

    const activeSession = session === null ? undefined : normalizeSession(session, key);
    if (explicitPrivateKeyOverride) {
      // An explicit key is a complete, non-persisted identity. Do not inherit
      // an OpenKey session (or require one) from the selected profile.
      await node.signIn();
    } else if (activeSession === undefined) {
      if (profile.authMethod === "local" && privateKey !== undefined) {
        await node.signIn();
      } else {
        return failed(summary, operationError(
          "SESSION_NOT_FOUND",
          "The selected profile does not have an active session.",
        ));
      }
    } else if (ownerSessionLacksProof(activeSession, profile)) {
      return failed(summary, operationError(
        "AUTH_REQUIRED",
        "The stored OpenKey session has no signed proof. Sign in again.",
        { retryable: false, details: { recovery: signInRecovery(profileName, summary.posture) } },
      ));
    } else {
      try {
        await restoreStoredSession(node, activeSession, session ?? {});
      } catch (error) {
        // node-sdk refuses expired or otherwise unusable persisted authority
        // (`AUTH_EXPIRED`) while verifying it locally, before any node request.
        // Only a new sign-in fixes that: the same non-retryable `AUTH_REQUIRED`
        // a node's 401 for a stale session produces.
        if (isRecord(error) && error.code === "AUTH_EXPIRED") {
          return failed(summary, operationError(
            "AUTH_REQUIRED",
            "The stored session has expired or is no longer valid. Sign in again.",
            { retryable: false },
          ));
        }
        throw error;
      }
    }

    // The restored node is the authority for the active session identity. In
    // particular, do not report the persisted verification method if SDK
    // restoration failed to install its key as the live session key.
    const activeSessionDid = normalizeDid(node.sessionDid);
    const livePrincipalDid = normalizeDid(node.did);
    const authenticatedSpace = explicitPrivateKeyOverride
      ? spaceForAuthenticatedPrincipal(livePrincipalDid)
      : undefined;
    // This API derives from the restored, verified base session rather than
    // from an SDK private field or a second parse of signed authority here.
    const livePermissions: PermissionEntry[] = [...node.getVerifiedSessionCapabilities()];
    const resolveSpace = operationSpaceResolver(node, authenticatedSpace ?? summary.space);
    let replayedGrants = 0;
    // A local sign-in without a persisted session has a fresh session key.
    // Neither that key nor an explicit private-key override may inherit this
    // profile's stored grants.
    if (!explicitPrivateKeyOverride && activeSession !== undefined) {
      const replay = await replayProfileDelegations(
        profileName,
        node as unknown as RuntimeDelegationActivator,
        { host: summary.host, migrate: true, resolveSpace },
      );
      replayedGrants = replay.installed.length;
      for (const installed of replay.installed) {
        livePermissions.push(...installed.effectivePermissions);
      }
      warnings.push(...replay.warnings);
    }

    const runtime: OperationRuntime = {
      node,
      granted: canonicalizeCapabilities(livePermissions),
      replayedGrants,
      get warnings() { return warnings.length === 0 ? undefined : warnings; },
      localOwner: explicitPrivateKeyOverride || isLocalOwnerProfile(profile),
      skippedGrantReasons: warnings.flatMap((warning) => warning.code === "STORED_GRANT_SKIPPED" ? [warning.reason] : []),
    };
    return {
      ok: true,
      context: {
        summary: {
          ...summary,
          posture: selectedPosture,
          ...(livePrincipalDid === undefined ? {} : { principalDid: livePrincipalDid }),
          ...(explicitPrivateKeyOverride && livePrincipalDid !== undefined
            ? { ownerDid: livePrincipalDid }
            : {}),
          ...(authenticatedSpace === undefined ? {} : { space: authenticatedSpace }),
          ...(activeSessionDid === undefined ? {} : { sessionDid: activeSessionDid }),
        },
        runtime,
      },
    };
  } catch (error) {
    return failed(summary, activationRoutingOperationError(error) ?? operationError(
      "NODE_ERROR",
      "The selected profile runtime could not be initialized.",
      { retryable: true },
    ), warnings);
  }
}

/**
 * The `"restored"` runtime uses the stored session and stored grants, never
 * signs in or migrates authority. Authentication files remain lock-free reads;
 * signed registry cache/high-water refresh uses its own atomic profile updates.
 * Node requests re-register unchanged grants and perform the operation itself.
 */
async function createRestoredRuntime(
  target: InvocationTarget,
  resolved: Extract<InvocationProfileResolution, { ok: true }>,
  registryVerdictCache?: RegistryVerdictCache,
): Promise<InvocationRuntimeResolution> {
  const summary = resolved.context;
  const profileName = summary.profile;
  const profile = resolved.profile;
  const tinycloudRegistryUrl = registryUrlForProfile(profile);
  // Before any read beyond the profile, any node construction or request.
  if (typeof target.privateKey === "string") {
    return failed(summary, operationError(
      "AUTH_REQUIRED",
      "This operation never signs in; an explicit private key has no stored session.",
      { details: { reason: "explicit_key" } },
    ));
  }

  const warnings: OperationWarning[] = [];
  try {
    const actualPosture = resolvePosture(profile);
    const selectedPosture = profile.authMethod === "local" ? "local-owner-key" : summary.posture;
    if (actualPosture !== summary.posture || selectedPosture !== summary.posture) {
      return failed(
        { ...summary, posture: actualPosture !== summary.posture ? actualPosture : selectedPosture },
        operationError(
          "PROFILE_POSTURE_NOT_ALLOWED",
          "The selected profile changed posture during runtime resolution.",
        ),
      );
    }

    const [session, key] = await Promise.all([
      readSession<StoredSession>(profileName),
      readJson<Record<string, unknown>>(`${profilePath(profileName)}/key.json`),
    ]);
    const activeSession = session === null ? undefined : normalizeSession(session, key);
    // No sign-in fallback, even for a local profile holding its key.
    if (activeSession === undefined) {
      return failed(summary, operationError(
        "SESSION_NOT_FOUND",
        "The selected profile does not have an active session. This operation never signs in.",
        { details: { recovery: signInRecovery(profileName, summary.posture) } },
      ));
    }
    if (ownerSessionLacksProof(activeSession, profile)) {
      return failed(summary, operationError(
        "AUTH_REQUIRED",
        "The stored OpenKey session has no signed proof. Sign in again.",
        { retryable: false, details: { recovery: signInRecovery(profileName, summary.posture) } },
      ));
    }

    // Migration writes profile state under the lock, so it is left to an
    // authenticated command. Without it, an unbound compact record could
    // still be one the migration would bind.
    if (!await bindingMigrationRecorded(profileName)) {
      const records = await readAdditionalDelegations<unknown>(profileName);
      if (records.some((entry) =>
        storedDelegationKind(entry) === "compact" &&
        !("authorityRequest" in (entry as Record<string, unknown>))
      )) {
        return failed(summary, operationError(
          "PROFILE_MIGRATION_REQUIRED",
          `Profile "${profileName}" has a one-time stored-grant upgrade to finish. Run one authenticated command on it (${CLI_NAME} --profile <profile> auth caps), then retry.`,
          { retryable: false, details: { recovery: migrationRecovery(profileName) } },
        ));
      }
    }

    const { TinyCloudNode: TinyCloudNodeConstructor } = nodeSdk;
    // Wallet-mode restore needs the profile's own key when it has one.
    const node = new TinyCloudNodeConstructor({
      host: summary.host,
      registryCacheStore: createProfileRegistryCacheStore(profileName),
      registrySequenceStore: createProfileRegistrySequenceStore(profileName),
      registryVerdictCache,
      onRegistryFallback: (_message, reason) => collectRegistryFallbackWarning(warnings, reason),
      ...nodeDestinationOptions(),
      ...(tinycloudRegistryUrl === undefined ? {} : { tinycloudRegistryUrl }),
      ...(typeof profile.privateKey === "string" ? { privateKey: profile.privateKey } : {}),
      sessionExpirationMs: OWNER_SESSION_EXPIRY_MS,
    });
    try {
      await restoreStoredSession(node, activeSession, session ?? {});
    } catch (error) {
      if (isRecord(error) && error.code === "AUTH_EXPIRED") {
        return failed(summary, operationError(
          "AUTH_REQUIRED",
          "The stored session has expired or is no longer valid. Sign in again.",
          { retryable: false, details: { recovery: signInRecovery(profileName, summary.posture) } },
        ));
      }
      throw error;
    }

    const activeSessionDid = normalizeDid(node.sessionDid);
    const livePrincipalDid = normalizeDid(node.did);
    const livePermissions: PermissionEntry[] = [...node.getVerifiedSessionCapabilities()];
    const replay = await replayStoredDelegationRecords(
      profileName,
      node as unknown as RuntimeDelegationActivator,
      { host: summary.host, resolveSpace: operationSpaceResolver(node, summary.space) },
    );
    for (const installed of replay.installed) {
      livePermissions.push(...installed.effectivePermissions);
    }
    warnings.push(...replay.warnings);

    const runtime: OperationRuntime = {
      node,
      granted: canonicalizeCapabilities(livePermissions),
      replayedGrants: replay.installed.length,
      get warnings() { return warnings.length === 0 ? undefined : warnings; },
      localOwner: isLocalOwnerProfile(profile),
      skippedGrantReasons: replay.warnings.flatMap((warning) => warning.code === "STORED_GRANT_SKIPPED" ? [warning.reason] : []),
    };
    return {
      ok: true,
      context: {
        summary: {
          ...summary,
          ...(livePrincipalDid === undefined ? {} : { principalDid: livePrincipalDid }),
          ...(activeSessionDid === undefined ? {} : { sessionDid: activeSessionDid }),
        },
        runtime,
      },
    };
  } catch (error) {
    return failed(summary, activationRoutingOperationError(error) ?? operationError(
      "NODE_ERROR",
      "The selected profile runtime could not be initialized.",
      { retryable: true },
    ), warnings);
  }
}

function spaceForAuthenticatedPrincipal(principal: string | undefined): string | undefined {
  if (principal === undefined) return undefined;
  try {
    const pkh = nodeSdk.parsePkhDid(principal);
    return pkh === null ? undefined : nodeSdk.makePkhSpaceId(pkh.address, pkh.chainId, "secrets");
  } catch {
    return undefined;
  }
}

function normalizeSession(
  session: StoredSession,
  key: Record<string, unknown> | null,
): Parameters<TinyCloudNode["restoreSession"]>[0] | undefined {
  const header = session.delegationHeader;
  const jwk = hasPrivateParameter(session.jwk) ? session.jwk : key;
  if (
    !isRecord(header) ||
    typeof header.Authorization !== "string" ||
    typeof session.delegationCid !== "string" ||
    typeof session.spaceId !== "string" ||
    !hasPrivateParameter(jwk) ||
    typeof session.verificationMethod !== "string"
  ) {
    return undefined;
  }

  return {
    delegationHeader: { Authorization: header.Authorization },
    delegationCid: session.delegationCid,
    spaceId: session.spaceId,
    jwk,
    verificationMethod: session.verificationMethod,
    ...(typeof session.address === "string" ? { address: session.address } : {}),
    ...(typeof session.chainId === "number" ? { chainId: session.chainId } : {}),
    ...(typeof session.siwe === "string" ? { siwe: session.siwe } : {}),
    ...(typeof session.signature === "string" ? { signature: session.signature } : {}),
    ...(Array.isArray(session.tinycloudHosts) && session.tinycloudHosts.every((host) => typeof host === "string")
      ? { tinycloudHosts: session.tinycloudHosts }
      : {}),
  };
}

function hasPrivateParameter(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value.d === "string" && value.d.length > 0;
}

function normalizeDid(value: string | undefined): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  return value.split("#", 1)[0];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectRegistryFallbackWarning(
  warnings: OperationWarning[],
  reason: RegistryFallbackReason = "using_default_node",
): void {
  if (!warnings.some((warning) => warning.code === "REGISTRY_UNAVAILABLE" && warning.reason === reason)) {
    warnings.push({ code: "REGISTRY_UNAVAILABLE", reason });
  }
}

function failed(
  context: RuntimeOperationContext["summary"],
  error: OperationError,
  warnings: readonly OperationWarning[] = [],
): InvocationRuntimeResolution {
  return { ok: false, context: failureSummary(context), error, ...(warnings.length === 0 ? {} : { warnings }) };
}

/**
 * A runtime that fails has no live identity, so its summary still carries the
 * stored profile `did` as `principalDid`. For a delegate session that is the
 * session key, while the same profile's successful runtimes report the live
 * principal (the owner): a failure would look like the principal had changed.
 * A delegate session's stored `did` is reported only when it is the owner.
 * Inspection summaries (`tinycloud.status`) are unchanged.
 */
function failureSummary(summary: RuntimeOperationContext["summary"]): RuntimeOperationContext["summary"] {
  const { principalDid, ...rest } = summary;
  if (summary.posture !== "delegate-session" || principalDid === undefined) return summary;
  return summary.ownerDid !== undefined && sameDid(principalDid, summary.ownerDid) ? summary : rest;
}

function sameDid(left: string, right: string): boolean {
  try {
    return nodeSdk.principalDidEquals(left, right);
  } catch {
    return false;
  }
}

function unresolvedSummary(target: InvocationTarget): RuntimeOperationContext["summary"] {
  return {
    profile: target.profile ?? "unresolved",
    host: target.host ?? "unresolved",
    posture: "unauthenticated",
  };
}
