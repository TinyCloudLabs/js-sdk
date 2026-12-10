import { sameTinyCloudNode } from "@tinycloud/sdk-core";
import * as nodeSdk from "@tinycloud/node-sdk";
import type {
  PermissionEntry,
  PortableDelegation,
  RuntimeDelegationActivator,
  ValidatedRuntimeDelegation,
} from "@tinycloud/node-sdk";
import { z } from "zod";

import {
  canonicalizeCapabilities,
  canonicalizeOperationCapabilities,
  delegationWithinRequest,
  evaluateAuthority,
  evaluateOperationAuthority,
  validateExactCapabilities,
  type OperationAuthorityAlternative,
} from "../authority.js";
import {
  createOrReusePermissionRequest,
  DelegationImportArtifactSchema,
  findPermissionRequest,
  listPermissionRequests,
  PermissionEntrySchema,
  type DelegationImportArtifact,
  type DelegationRequestBinding,
  type PermissionRequestArtifact,
} from "../artifacts.js";
import type {
  OperationContext,
  OperationDefinition,
  OperationExecutionOutcome,
  OperationExposure,
  OperationSensitivity,
  RuntimeOperationContext,
  TinyCloudPosture,
} from "../contract.js";
import { activationRoutingOperationError, operationError } from "../errors.js";
import { inspectStoredDelegation } from "../delegation-binding.js";
import { invalidInputMessage } from "../invalid-input.js";
import { lookupOperation } from "../registry.js";
import {
  readAdditionalDelegations,
  readSession,
  readProfile,
  updateProfileStore,
  withProfileLock,
} from "../state.js";
import { operationSpaceResolver } from "../secrets.js";

type CapabilitiesInput = Record<never, never>;
type CapabilitiesOutput = { readonly capabilities: readonly PermissionEntry[] };
type AuthRequestInput =
  | Readonly<{ requestId: string }>
  | Readonly<{
    operationId: string;
    operationVersion: number;
    input?: unknown;
  }>;
type AuthRequestOutput = Readonly<{
  missing: readonly PermissionEntry[];
  request?: PermissionRequestArtifact;
}>;
type AuthImportOutput = Readonly<{
  cid: string;
  effectivePermissions: readonly PermissionEntry[];
  expiry: string;
  audience: string;
  host: string;
  activated: true;
  alreadyPresent: boolean;
}>;

const EmptyInputSchema: z.ZodType<CapabilitiesInput> = z.object({}).strict();
const CapabilitiesOutputSchema: z.ZodType<CapabilitiesOutput> = z.object({
  capabilities: z.array(PermissionEntrySchema),
}).strict();
const AuthRequestInputSchema: z.ZodType<AuthRequestInput> = z.union([
  z.object({ requestId: z.string().min(1) }).strict(),
  z.object({
    operationId: z.string().min(1),
    operationVersion: z.number().int().positive(),
    input: z.unknown(),
  }).strict().superRefine((value, issue) => {
    if (!Object.prototype.hasOwnProperty.call(value, "input")) {
      issue.addIssue({ code: z.ZodIssueCode.custom, message: "Operation input is required." });
    }
  }),
]);
const PermissionRequestOutputSchema = z.object({
  kind: z.literal("tinycloud.auth.request"),
  version: z.literal(1),
  requestId: z.string().min(1),
  createdAt: z.string().datetime({ offset: true }),
  profile: z.string().min(1),
  posture: z.enum(["owner-openkey", "delegate-session", "local-owner-key", "unauthenticated"]),
  operatorType: z.enum(["human", "agent"]),
  host: z.string().min(1),
  sessionDid: z.string().min(1),
  ownerDid: z.string().min(1).optional(),
  spaceId: z.string().min(1).optional(),
  requestedExpiry: z.union([z.string(), z.number()]).optional(),
  requested: z.array(PermissionEntrySchema).min(1),
  command: z.object({ argv: z.array(z.string()).min(1), cwd: z.string().min(1) }).strict().optional(),
}).strict();
const AuthRequestOutputSchema: z.ZodType<AuthRequestOutput> = z.object({
  missing: z.array(PermissionEntrySchema),
  request: PermissionRequestOutputSchema.optional(),
}).strict();
const AuthImportOutputSchema: z.ZodType<AuthImportOutput> = z.object({
  cid: z.string().min(1),
  effectivePermissions: z.array(PermissionEntrySchema),
  expiry: z.string().datetime({ offset: true }),
  audience: z.string().min(1),
  host: z.string().min(1),
  activated: z.literal(true),
  alreadyPresent: z.boolean(),
}).strict();

const AUTH_POSTURES: readonly TinyCloudPosture[] = [
  "owner-openkey",
  "delegate-session",
  "local-owner-key",
];
const AUTH_EXPOSURE: OperationExposure = {
  cli: { status: "required" },
  mcp: { status: "required" },
  skill: { status: "required" },
  docs: { status: "required" },
};
const AUTH_CAPABILITIES_SENSITIVITY: OperationSensitivity = { input: [], output: [] };
const AUTH_REQUEST_SENSITIVITY: OperationSensitivity = { input: ["/input"], output: [] };
const AUTH_IMPORT_SENSITIVITY: OperationSensitivity = { input: [""], output: [] };

/**
 * Internal I2 auth definitions. Registry integration intentionally owns their
 * registration and root exports remain limited to invokeOperation.
 */
type AuthOperationDefinition =
  | OperationDefinition<CapabilitiesInput, CapabilitiesOutput>
  | OperationDefinition<AuthRequestInput, AuthRequestOutput>
  | OperationDefinition<DelegationImportArtifact, AuthImportOutput>;

export const authOperationDefinitions: readonly AuthOperationDefinition[] = [
  {
    id: "tinycloud.auth.capabilities",
    version: 1,
    title: "TinyCloud active capabilities",
    description: "Inspect validated active runtime capabilities for the selected profile.",
    input: EmptyInputSchema,
    output: CapabilitiesOutputSchema,
    effects: ["read"],
    runtime: "authenticated",
    postures: AUTH_POSTURES,
    exposure: AUTH_EXPOSURE,
    sensitivity: AUTH_CAPABILITIES_SENSITIVITY,
    authority: async () => [],
    execute: async (context: OperationContext): Promise<OperationExecutionOutcome<CapabilitiesOutput>> => ({
      status: "ok",
      output: {
        capabilities: canonicalizeCapabilities(
          (context.runtime?.granted ?? []) as unknown as PermissionEntry[],
        ),
      },
    }),
  },
  {
    id: "tinycloud.auth.request",
    version: 1,
    title: "Request TinyCloud capabilities",
    description: "Create or recover an exact stored request from a canonical operation planner.",
    input: AuthRequestInputSchema,
    output: AuthRequestOutputSchema,
    effects: ["local_write"],
    runtime: "authenticated",
    postures: AUTH_POSTURES,
    exposure: AUTH_EXPOSURE,
    sensitivity: AUTH_REQUEST_SENSITIVITY,
    authority: async () => [],
    execute: (context: OperationContext, input: AuthRequestInput) => requestExactAuthority(
      context as RuntimeOperationContext,
      input,
    ),
  },
  {
    id: "tinycloud.auth.import",
    version: 1,
    title: "Import TinyCloud delegation",
    description: "Validate, activate, and persist one request-bound runtime delegation.",
    input: DelegationImportArtifactSchema,
    output: AuthImportOutputSchema,
    effects: ["local_write"],
    runtime: "authenticated",
    postures: AUTH_POSTURES,
    exposure: AUTH_EXPOSURE,
    sensitivity: AUTH_IMPORT_SENSITIVITY,
    invalidInputErrorCode: "DELEGATION_ARTIFACT_INVALID",
    authority: async () => [],
    execute: (context: OperationContext, input: DelegationImportArtifact) => importRequestBoundDelegation(
      context as RuntimeOperationContext,
      input,
    ),
  },
];

async function requestExactAuthority(
  context: RuntimeOperationContext,
  input: AuthRequestInput,
): Promise<OperationExecutionOutcome<AuthRequestOutput>> {
  const sessionDid = context.summary.sessionDid;
  if (sessionDid === undefined) return missingSession();

  if ("requestId" in input) {
    try {
      const request = await findPermissionRequest(context.summary.profile, input.requestId, {
        sessionDid,
        host: context.summary.host,
        posture: context.summary.posture,
        operatorType: context.summary.operatorType ?? "human",
        ...(context.summary.ownerDid === undefined ? {} : { ownerDid: context.summary.ownerDid }),
        ...(context.summary.space === undefined ? {} : { spaceId: context.summary.space }),
      });
      if (request === null) {
        return invalidInput("The requested authority request is not available for this session.");
      }
      if (request.profile !== context.summary.profile) {
        return invalidInput("The requested authority request is not available for this profile.");
      }
      const required = exactCapabilities(request.requested);
      if (required === undefined) {
        return operationFailure(
          "PERMISSION_HINT_INVALID",
          "The stored authority request has invalid capabilities.",
        );
      }
      const evaluation = evaluateAuthority(
        context.runtime.granted as unknown as PermissionEntry[],
        required,
      );
      if (evaluation.satisfied) {
        return { status: "ok", output: { missing: [] } };
      }
      const narrowed = await createOrReusePermissionRequest({
        profile: context.summary.profile,
        posture: context.summary.posture,
        operatorType: context.summary.operatorType ?? "human",
        host: context.summary.host,
        sessionDid,
        ...(context.summary.ownerDid === undefined ? {} : { ownerDid: context.summary.ownerDid }),
        ...(context.summary.space === undefined ? {} : { spaceId: context.summary.space }),
        missing: evaluation.missing,
        granted: context.runtime.granted as unknown as PermissionEntry[],
      });
      if (narrowed.status === "satisfied") return { status: "ok", output: { missing: [] } };
      return { status: "ok", output: { missing: evaluation.missing, request: narrowed.request } };
    } catch {
      return internalFailure();
    }
  }

  const target = lookupOperation(input.operationId, input.operationVersion);
  if (target.status === "operation_not_found") {
    return operationFailure("OPERATION_NOT_FOUND", "The requested operation is not registered.");
  }
  if (target.status === "operation_version_unsupported") {
    return operationFailure(
      "OPERATION_VERSION_UNSUPPORTED",
      "The requested operation version is not supported.",
    );
  }
  if (target.definition.id === "tinycloud.auth.request") {
    return invalidInput("Authority requests cannot plan themselves.");
  }
  if (!target.definition.postures.includes(context.summary.posture)) {
    return operationFailure(
      "PROFILE_POSTURE_NOT_ALLOWED",
      "The active profile posture cannot execute this operation.",
    );
  }

  const parsed = target.definition.input.safeParse(input.input);
  if (!parsed.success) return invalidInput(invalidInputMessage(target.definition.input, parsed.error));

  try {
    const planned = await target.definition.authority(context, parsed.data);
    const required = exactCapabilities(planned);
    if (required === undefined) {
      return operationFailure(
        "PERMISSION_HINT_INVALID",
        "The operation returned an invalid permission requirement.",
      );
    }
    let evaluation;
    if (target.definition.authorityAlternatives !== undefined) {
      const rawAlts = await target.definition.authorityAlternatives(context, parsed.data);
      const alternatives: OperationAuthorityAlternative[] = [];
      for (const entry of rawAlts) {
        const replaces = exactCapabilities([entry.replaces]);
        const satisfiedBy = exactCapabilities([entry.satisfiedBy]);
        if (replaces?.[0] !== undefined && satisfiedBy?.[0] !== undefined) {
          alternatives.push({ replaces: replaces[0], satisfiedBy: satisfiedBy[0] });
        }
      }
      const resolveSpace = operationSpaceResolver(context.runtime.node, context.summary.space);
      evaluation = evaluateOperationAuthority(
        context.runtime.granted as unknown as PermissionEntry[],
        required,
        resolveSpace,
        alternatives,
      );
    } else {
      evaluation = evaluateAuthority(
        context.runtime.granted as unknown as PermissionEntry[],
        required,
      );
    }
    if (evaluation.satisfied) {
      // Do not call the artifact store: even a retention-only write is not an
      // allowed side effect for an already-authorized request.
      return { status: "ok", output: { missing: [] } };
    }
    const request = await createOrReusePermissionRequest({
      profile: context.summary.profile,
      posture: context.summary.posture,
      operatorType: context.summary.operatorType ?? "human",
      host: context.summary.host,
      sessionDid,
      ...(context.summary.ownerDid === undefined ? {} : { ownerDid: context.summary.ownerDid }),
      ...(context.summary.space === undefined ? {} : { spaceId: context.summary.space }),
      missing: evaluation.missing,
      granted: context.runtime.granted as unknown as PermissionEntry[],
    });
    if (request.status === "satisfied") return { status: "ok", output: { missing: [] } };
    return {
      status: "ok",
      output: { missing: evaluation.missing, request: request.request },
    };
  } catch {
    return internalFailure();
  }
}

async function importRequestBoundDelegation(
  context: RuntimeOperationContext,
  input: DelegationImportArtifact,
): Promise<OperationExecutionOutcome<AuthImportOutput>> {
  try {
    const requestId = input.requestId;
    const expectedCid = input.delegationCid;
    const snapshot = JSON.stringify(input.delegation);
    if (snapshot === undefined) return invalidDelegation();
    const rawDelegation = JSON.parse(snapshot) as Record<string, unknown>;
    if (typeof rawDelegation.delegateDID !== "string") return invalidDelegation();
    if (context.summary.sessionDid !== undefined && !samePrincipal(
      rawDelegation.delegateDID,
      context.summary.sessionDid,
    )) {
      return audienceMismatch(context.summary.sessionDid, rawDelegation.delegateDID);
    }
    const initial = await importState(context, requestId);
    if (!initial.ok) return initial.result;
    const { request, sessionDid, host } = initial;
    const explicitHost = rawDelegation.host;
    if (explicitHost !== undefined && typeof explicitHost !== "string") {
      return invalidDelegation();
    }
    const expiry = normalizeExpiry(rawDelegation.expiry);
    if (expiry === undefined) return invalidDelegation();
    if (expiry.getTime() <= Date.now()) return expiredDelegation();
    if (expectedCid !== undefined && expectedCid !== rawDelegation.cid) {
      return invalidDelegation();
    }
    if (!samePrincipal(rawDelegation.delegateDID, sessionDid)) {
      return audienceMismatch(sessionDid, rawDelegation.delegateDID);
    }

    const delegation = {
      ...rawDelegation,
      expiry,
      host: explicitHost ?? host,
    } as PortableDelegation;
    // A renewal lease is stored only when the owner signed it for exactly this owner-signed grant to this session.
    const renewal = input.renewal;
    if (renewal !== undefined && !await renewsDelegation(delegation, renewal, sessionDid)) {
      return operationFailure(
        "DELEGATION_ARTIFACT_INVALID",
        "The renewal lease does not renew this delegation.",
      );
    }
    const node = context.runtime.node as RuntimeDelegationActivator;
    const resolveSpace = operationSpaceResolver(node, context.summary.space);
    const authorityRequest = {
      requestId: request.requestId,
      requested: request.requested,
    } satisfies DelegationRequestBinding;
    const inspected = await inspectStoredDelegation({ delegation, authorityRequest }, {
      node,
      host,
      resolveSpace,
    });
    if (inspected.local !== "verified") {
      if (
        (inspected.local === "not_checked" && inspected.because === "expired") ||
        (inspected.local === "refused" && inspected.reason === "expired")
      ) return expiredDelegation();
      if (inspected.local === "refused" && inspected.reason === "host_mismatch") {
        return hostMismatch(host, typeof explicitHost === "string" ? explicitHost : host);
      }
      if (inspected.local === "refused" && inspected.reason === "outside_request") {
        return operationFailure(
          "DELEGATION_REJECTED",
          "The delegation exceeds the stored authority request.",
        );
      }
      return operationFailure(
        "DELEGATION_REJECTED",
        "The delegation was rejected by the TinyCloud runtime.",
        inspected.local === "refused" ? { reason: inspected.reason } : undefined,
      );
    }
    const effectivePermissions = canonicalizeCapabilities(inspected.effectivePermissions);
    const expiresAt = inspected.expiry.getTime();

    return await withProfileLock(context.summary.profile, async (): Promise<OperationExecutionOutcome<AuthImportOutput>> => {
      const state = await importState(context, requestId);
      if (!state.ok) return state.result;
      if (state.sessionDid !== sessionDid || !sameTinyCloudNode(normalizeHost(state.host), normalizeHost(host))) {
        return audienceMismatch(state.sessionDid, sessionDid);
      }
      if (state.request.profile !== context.summary.profile ||
        !samePrincipal(state.request.sessionDid, sessionDid) ||
        !sameTinyCloudNode(normalizeHost(state.request.host), normalizeHost(host)) ||
        JSON.stringify(canonicalizeOperationCapabilities(state.request.requested, resolveSpace)) !==
          JSON.stringify(canonicalizeOperationCapabilities(request.requested, resolveSpace))) {
        return operationFailure(
          "DELEGATION_ARTIFACT_INVALID",
          "The delegation does not reference a current stored request.",
        );
      }
      if (!delegationWithinRequest(state.request.requested, effectivePermissions, resolveSpace)) {
        return operationFailure(
          "DELEGATION_REJECTED",
          "The delegation exceeds the stored authority request.",
        );
      }
      const previousRecords = await readAdditionalDelegations<unknown>(context.summary.profile);
      let completed = false;
      try {
        const alreadyPresent = await updateProfileStore<Record<string, unknown>, boolean>(
          context.summary.profile,
          "additional-delegations",
          (records) => {
            const record = {
              delegation,
              permissions: effectivePermissions,
              authorityRequest,
              ...(renewal === undefined ? {} : { renewal }),
            };
            const position = records.findIndex((entry) => delegationCid(entry) === inspected.cid);
            const others = records.filter((entry) => delegationCid(entry) !== inspected.cid);
            return {
              records: position !== -1
                ? [...others.slice(0, position), record, ...others.slice(position)]
                : [...records, record],
              result: position !== -1,
            };
          },
        );
        if (expiresAt <= Date.now()) return expiredDelegation();

        let activated: ValidatedRuntimeDelegation;
        let outsideRequest = false;
        try {
          activated = await nodeSdk.activateValidatedRuntimeDelegation(node, delegation, {
            host,
            authorize: (permissions) => {
              outsideRequest = !delegationWithinRequest(state.request.requested, permissions, resolveSpace);
              return !outsideRequest;
            },
          });
        } catch (error) {
          const routing = activationRoutingOperationError(error);
          if (routing) return { status: "error", error: routing };
          const reason = typeof error === "object" && error !== null && "reason" in error ? error.reason : undefined;
          if (reason === "expired") return expiredDelegation();
          if (reason === "host_mismatch") return hostMismatch(host, typeof explicitHost === "string" ? explicitHost : host);
          if (outsideRequest) {
            return operationFailure(
              "DELEGATION_REJECTED",
              "The delegation exceeds the stored authority request.",
            );
          }
          return operationFailure(
            "DELEGATION_REJECTED",
            "The delegation was rejected by the TinyCloud runtime.",
            typeof reason === "string" ? { reason } : undefined,
          );
        }
        const current = await importState(context, requestId);
        if (!current.ok) return current.result;
        if (current.sessionDid !== sessionDid || !sameTinyCloudNode(normalizeHost(current.host), normalizeHost(host))) {
          return audienceMismatch(current.sessionDid, sessionDid);
        }
        if (JSON.stringify(canonicalizeOperationCapabilities(current.request.requested, resolveSpace)) !==
          JSON.stringify(canonicalizeOperationCapabilities(state.request.requested, resolveSpace))) {
          return operationFailure(
            "DELEGATION_ARTIFACT_INVALID",
            "The delegation does not reference a current stored request.",
          );
        }
        if (expiresAt <= Date.now()) return expiredDelegation();
        const output: AuthImportOutput = {
          cid: activated.cid,
          effectivePermissions: canonicalizeCapabilities(activated.effectivePermissions),
          expiry: activated.expiry.toISOString(),
          audience: activated.audience,
          host: activated.host,
          activated: true,
          alreadyPresent,
        };
        completed = true;
        return { status: "ok", output };
      } finally {
        if (!completed) {
          await updateProfileStore<unknown, void>(
            context.summary.profile,
            "additional-delegations",
            () => ({ records: previousRecords, result: undefined }),
          );
        }
      }
    });
  } catch {
    return internalImportFailure();
  }
}

/**
 * Whether `renewal` is an owner-signed lease on exactly `delegation`, a proofless grant the same owner signed to
 * `sessionDid`. Local signed bytes only; the node admitted the lease and stays authoritative for its live state.
 */
async function renewsDelegation(
  delegation: PortableDelegation,
  renewal: NonNullable<DelegationImportArtifact["renewal"]>,
  sessionDid: string,
): Promise<boolean> {
  const authorization = delegation.delegationHeader?.Authorization;
  if (typeof authorization !== "string" || authorization.replace(/^Bearer\s+/i, "").includes(".") ||
    typeof delegation.ownerAddress !== "string" || typeof delegation.chainId !== "number" ||
    renewal.receipt.originalCid !== delegation.cid) return false;
  try {
    const { verifyOwnerRenewalLease } = await import("@tinycloud/sdk-core/delegations/renewal-receipt");
    await verifyOwnerRenewalLease(
      { delegationHeader: { Authorization: authorization }, delegationCid: delegation.cid, verificationMethod: sessionDid },
      `did:pkh:eip155:${delegation.chainId}:${delegation.ownerAddress}`,
      renewal,
    );
    return true;
  } catch {
    return false;
  }
}

async function importState(
  context: RuntimeOperationContext,
  requestId: string,
): Promise<
  | { ok: true; request: PermissionRequestArtifact; sessionDid: string; host: string }
  | { ok: false; result: OperationExecutionOutcome<never> }
> {
  const sessionDid = await currentSessionDid(context.summary.profile);
  if (sessionDid === undefined) return { ok: false, result: missingSession() };
  if (context.summary.sessionDid === undefined || !samePrincipal(context.summary.sessionDid, sessionDid)) {
    return { ok: false, result: audienceMismatch(sessionDid, context.summary.sessionDid ?? "unknown") };
  }
  const current = await readProfile<Record<string, unknown>>(context.summary.profile);
  const host = typeof current?.host === "string" ? current.host : context.summary.host;
  if (!sameTinyCloudNode(normalizeHost(host), normalizeHost(context.summary.host))) {
    return { ok: false, result: hostMismatch(context.summary.host, host) };
  }
  let requests: PermissionRequestArtifact[];
  try {
    requests = await listPermissionRequests(context.summary.profile, {
      profile: context.summary.profile,
      host: context.summary.host,
      sessionDid,
      posture: context.summary.posture,
      operatorType: context.summary.operatorType ?? "human",
      ...(context.summary.ownerDid === undefined ? {} : { ownerDid: context.summary.ownerDid }),
      ...(context.summary.space === undefined ? {} : { spaceId: context.summary.space }),
    });
  } catch {
    return {
      ok: false,
      result: operationFailure(
        "DELEGATION_ARTIFACT_INVALID",
        "The stored authority request is malformed.",
      ),
    };
  }
  const request = requests.find((candidate) => candidate.requestId === requestId);
  if (request === undefined || request.profile !== context.summary.profile) {
    return {
      ok: false,
      result: operationFailure(
        "DELEGATION_ARTIFACT_INVALID",
        "The delegation does not reference a stored request for this profile.",
      ),
    };
  }
  if (!sameTinyCloudNode(normalizeHost(request.host), normalizeHost(host))) {
    return { ok: false, result: hostMismatch(host, request.host) };
  }
  if (!samePrincipal(request.sessionDid, sessionDid)) {
    return { ok: false, result: audienceMismatch(sessionDid, request.sessionDid) };
  }
  return { ok: true, request, sessionDid, host };
}

function exactCapabilities(value: unknown): PermissionEntry[] | undefined {
  return validateExactCapabilities(value);
}

function normalizeExpiry(value: unknown): Date | undefined {
  const expiry = value instanceof Date ? value : typeof value === "string" ? new Date(value) : undefined;
  return expiry !== undefined && !Number.isNaN(expiry.getTime()) ? expiry : undefined;
}

function normalizeHost(host: string): string {
  return host.replace(/\/+$/, "");
}

function samePrincipal(left: string, right: string): boolean {
  return left.split("#", 1)[0] === right.split("#", 1)[0];
}

function delegationCid(value: Record<string, unknown>): string | undefined {
  const delegation = value.delegation;
  if (delegation === null || typeof delegation !== "object") return undefined;
  const cid = (delegation as { cid?: unknown }).cid;
  return typeof cid === "string" ? cid : undefined;
}

async function currentSessionDid(profile: string): Promise<string | undefined> {
  const session = await readSession<Record<string, unknown>>(profile);
  if (session === null || typeof session.verificationMethod !== "string") return undefined;
  return session.verificationMethod.split("#", 1)[0] || undefined;
}

function missingSession(): OperationExecutionOutcome<never> {
  return operationFailure("SESSION_NOT_FOUND", "The selected profile does not have an active session.");
}

function invalidDelegation(): OperationExecutionOutcome<never> {
  return operationFailure("DELEGATION_ARTIFACT_INVALID", "The delegation artifact is invalid.");
}

function expiredDelegation(): OperationExecutionOutcome<never> {
  return operationFailure("DELEGATION_EXPIRED", "The delegation has expired.");
}

function audienceMismatch(expectedSessionDid: string, artifactAudience: string): OperationExecutionOutcome<never> {
  return operationFailure("DELEGATION_AUDIENCE_MISMATCH", "The delegation is for a different session.", {
    expectedSessionDid,
    artifactAudience,
  });
}

function hostMismatch(expectedHost: string, artifactHost: string): OperationExecutionOutcome<never> {
  return operationFailure("DELEGATION_HOST_MISMATCH", "The delegation is for a different host.", {
    expectedHost,
    artifactHost,
  });
}

function invalidInput(message: string): OperationExecutionOutcome<never> {
  return operationFailure("INPUT_INVALID", message);
}

function internalFailure(): OperationExecutionOutcome<never> {
  return operationFailure("INTERNAL_ERROR", "The authority request could not be completed.");
}

function internalImportFailure(): OperationExecutionOutcome<never> {
  return operationFailure("INTERNAL_ERROR", "The delegation import could not be completed.");
}

function operationFailure(
  code: Parameters<typeof operationError>[0],
  message: string,
  details?: Readonly<Record<string, unknown>>,
): OperationExecutionOutcome<never> {
  return { status: "error", error: operationError(code, message, { ...(details === undefined ? {} : { details }) }) };
}
