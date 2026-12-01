import type { z } from "zod";
import type { RegistryFallbackReason } from "@tinycloud/sdk-core";

import type { OperationError, OperationErrorCode } from "./errors.js";

/** A stable, cross-surface operation identifier. */
export type OperationId = string;

/** JSON Pointer syntax from RFC 6901, including the empty pointer for a root value. */
export type JsonPointer = "" | `/${string}`;

export type OperationEffect =
  | "read"
  | "local_write"
  | "write"
  | "destructive"
  | "external";

export type TinyCloudPosture =
  | "owner-openkey"
  | "delegate-session"
  | "local-owner-key"
  | "unauthenticated";

export type OperationOperatorType = "human" | "agent";

export type SurfaceDisposition =
  | Readonly<{ status: "required" }>
  | Readonly<{ status: "excluded"; reason: string }>;

/**
 * Safe identity reported with every result. This deliberately excludes keys,
 * tokens, delegations, grants, and operation inputs or outputs.
 */
export interface OperationContextSummary {
  readonly profile: string;
  readonly host: string;
  readonly posture: TinyCloudPosture;
  readonly operatorType?: OperationOperatorType;
  readonly principalDid?: string;
  readonly sessionDid?: string;
  readonly ownerDid?: string;
  readonly space?: string;
}

/**
 * The profile foundation constructs this context for every invocation. The
 * invocation target never supplies an execution context or runtime object.
 */
export interface OperationContext {
  readonly summary: OperationContextSummary;
  /** Present for every normal invocation; optional for focused definition tests. */
  readonly runtime?: OperationRuntime;
}

/**
 * Per-invocation authority that is constructed inside operations. It is never
 * caller supplied and it is deliberately absent from result envelopes.
 */
export interface OperationRuntime {
  readonly node: unknown;
  readonly granted: readonly CapabilityRequirement[];
  /** Diagnostics gathered while building the runtime, attached to the result. */
  readonly warnings?: readonly OperationWarning[];
  /**
   * Internal, never projected. Whether the live identity is a local owner key
   * (an explicit key, or a profile `isLocalOwnerProfile` accepts). Set by every
   * runtime this package builds; optional only for focused definition tests.
   */
  readonly localOwner?: boolean;
  /** Internal, never projected: the reasons stored grants were skipped during replay. */
  readonly skippedGrantReasons?: readonly StoredGrantSkipReason[];
  /** Successful stored-grant replays, for value-free hosted call diagnostics. */
  readonly replayedGrants?: number;
}

/**
 * Why a stored grant was not used. A fixed vocabulary: diagnostics never
 * carry exception text, node responses, URLs or other stored transport data.
 * `unbound`: the record has no valid request binding where one is required;
 * `outside_request`: its signed authority exceeds its binding;
 * `unrouted`: the owner's verified storage settings (registry record) name no
 * storage server for what it covers;
 * `activation_unavailable`: the node could not be reached, timed out, was
 * rate limited or failed (transport, 408, 429, 5xx) while activating it;
 * `activation_unauthenticated`: the node answered 401 while activating it.
 */
export const STORED_GRANT_SKIP_REASONS = [
  "malformed",
  "unbound",
  "outside_request",
  "unrouted",
  "host_mismatch",
  "expired",
  "cid_mismatch",
  "authority_invalid",
  "proof_missing",
  "proof_invalid",
  "owner_mismatch",
  "audience_mismatch",
  "resources_mismatch",
  "unsupported",
  "activation_rejected",
  "activation_unavailable",
  "activation_unauthenticated",
  "invalid",
] as const;

export type StoredGrantSkipReason = typeof STORED_GRANT_SKIP_REASONS[number];

/**
 * The string form of every delegation CID TinyCloud computes: CIDv1, raw
 * codec, BLAKE3-256 multihash, base32. A published `grantCid` also has to be
 * the CID recomputed from the stored authorization bytes.
 */
export const DELEGATION_CID_PATTERN = "^bafkr4i[a-z2-7]{52}$";

/**
 * A value-free non-fatal diagnostic attached to a result. Stored-grant
 * diagnostics carry a verified CID only; a registry fallback names no owner,
 * host, authority or secret.
 */
export type OperationWarning = Readonly<{
  code: "STORED_GRANT_SKIPPED";
  reason: StoredGrantSkipReason;
  grantCid?: string;
}> | Readonly<{
  code: "REGISTRY_UNAVAILABLE";
  reason: RegistryFallbackReason;
  grantCid?: never;
}>;

/** Context given to planners and handlers after runtime authentication. */
export interface RuntimeOperationContext extends OperationContext {
  readonly runtime: OperationRuntime;
}

export type AuthorityPlanningContext = RuntimeOperationContext;

/**
 * Capability details are finalized by the authority/artifacts increment. The
 * kernel intentionally preserves them as canonical operation-owned data.
 */
export type CapabilityRequirement = Readonly<Record<string, unknown>>;

/**
 * An exact capability that may satisfy a specific planned requirement during
 * preflight — for example, a secret's own exact named encryption key
 * satisfying `tinycloud.secrets.get@1`'s bare-network decrypt requirement
 * without accepting prefixes, wildcards, or other secrets.
 */
export interface CapabilityAlternative {
  readonly replaces: CapabilityRequirement;
  readonly satisfiedBy: CapabilityRequirement;
}

export interface PermissionRequestArtifact {
  readonly requestId: string;
  readonly [key: string]: unknown;
}

export interface ApprovalAction {
  readonly kind: "openkey";
  readonly requestId: string;
  readonly url?: string;
  readonly fallback: string;
}

export interface SetupAction {
  readonly kind: string;
  readonly [key: string]: unknown;
}

export interface OperationRef {
  readonly operationId: OperationId;
  readonly operationVersion: number;
}

export interface RetryDescriptor extends OperationRef {
  readonly inputDigest: string;
  readonly safeInput?: Readonly<Record<string, unknown>>;
  readonly requiresCallerInput: boolean;
}

export interface OperationSensitivity {
  readonly input: readonly JsonPointer[];
  readonly output: readonly JsonPointer[];
}

/**
 * An inspection operation may read safe local profile state without creating a
 * node or authenticating. An authenticated operation gets a runtime that may
 * sign in. A restored operation gets a runtime built only from the profile's
 * stored session: it never signs in, migrates, takes a profile lock or writes
 * profile state.
 */
export type OperationRuntimeRequirement = "authenticated" | "inspection" | "restored";

export interface OperationExposure {
  readonly cli: SurfaceDisposition;
  readonly mcp: SurfaceDisposition;
  readonly skill: SurfaceDisposition;
  readonly docs: SurfaceDisposition;
}

export interface OperationOkResult<O> {
  readonly status: "ok";
  readonly operation: OperationRef;
  readonly context: OperationContextSummary;
  readonly output: O;
  readonly warnings?: readonly OperationWarning[];
}

export interface OperationAuthorityRequiredResult {
  readonly status: "authority_required";
  readonly operation: OperationRef;
  readonly context: OperationContextSummary;
  readonly missing: readonly CapabilityRequirement[];
  readonly request: PermissionRequestArtifact;
  readonly approval: ApprovalAction;
  readonly retry: RetryDescriptor;
  readonly warnings?: readonly OperationWarning[];
}

export interface OperationSetupRequiredResult {
  readonly status: "setup_required";
  readonly operation: OperationRef;
  readonly context: OperationContextSummary;
  readonly setup: SetupAction;
  readonly retry: RetryDescriptor;
  readonly warnings?: readonly OperationWarning[];
}

export interface OperationErrorResult {
  readonly status: "error";
  readonly operation: OperationRef;
  readonly context: OperationContextSummary;
  readonly error: OperationError;
  readonly warnings?: readonly OperationWarning[];
}

export type OperationResult<O> =
  | OperationOkResult<O>
  | OperationAuthorityRequiredResult
  | OperationSetupRequiredResult
  | OperationErrorResult;

/**
 * Handler outcomes intentionally omit invocation-owned operation, context, and
 * retry metadata. The kernel attaches those values after validation.
 */
export type OperationExecutionOutcome<O> =
  | Readonly<{ status: "ok"; output: O }>
  | Readonly<{
      status: "authority_required";
      missing: readonly CapabilityRequirement[];
      request: PermissionRequestArtifact;
      approval: ApprovalAction;
      requiresCallerInput?: boolean;
    }>
  | Readonly<{
      status: "setup_required";
      setup: SetupAction;
      requiresCallerInput?: boolean;
    }>
  | Readonly<{ status: "error"; error: OperationError }>;

/**
 * Internal registry material. It is intentionally never re-exported by the
 * package root: projections can execute only by operation id and version.
 */
export interface OperationDefinition<I, O> {
  readonly id: OperationId;
  readonly version: 1;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  readonly effects: readonly OperationEffect[];
  readonly runtime: OperationRuntimeRequirement;
  readonly postures: readonly TinyCloudPosture[];
  readonly exposure: OperationExposure;
  readonly sensitivity: OperationSensitivity;
  /** A definition may give malformed transport artifacts a stable error code. */
  readonly invalidInputErrorCode?: OperationErrorCode;
  /**
   * Response deadline. When set, `invokeOperation` returns a retryable
   * `NODE_UNREACHABLE` if the invocation has not finished within it; work
   * already started is abandoned, not cancelled.
   */
  readonly deadlineMs?: number;
  readonly authority: (
    context: AuthorityPlanningContext,
    input: I,
  ) => Promise<readonly CapabilityRequirement[]>;
  /**
   * Optional exact capability alternatives that satisfy a planned requirement
   * during preflight without requiring the broader requirement or accepting
   * prefixes, wildcards, or unrelated resources.
   */
  readonly authorityAlternatives?: (
    context: AuthorityPlanningContext,
    input: I,
  ) => Promise<readonly CapabilityAlternative[]>;
  /**
   * Additional exact capabilities a node may name in a runtime permission hint
   * alongside `authority(...)` — for example, a secret's own named encryption
   * key when opening a v2 envelope. Never widens preflight or allows wildcards.
   */
  readonly runtimeHints?: (
    context: AuthorityPlanningContext,
    input: I,
  ) => Promise<readonly CapabilityRequirement[]>;
  readonly execute: (
    context: OperationContext,
    input: I,
  ) => Promise<OperationExecutionOutcome<O>>;
}

/**
 * The only caller-controlled invocation settings. `privateKey` is a CLI-only,
 * nonpersistable override; it is deliberately excluded from result metadata,
 * retry descriptors, diagnostics, and all state written by this package.
 */
export interface InvocationTarget {
  readonly profile?: string;
  readonly host?: string;
  /**
   * Absolute home directory used for this invocation's TinyCloud profile
   * state. Hosted projections set this per authenticated principal so
   * concurrent tenants never share process-global TC_HOME state.
   */
  readonly stateRoot?: string;
  readonly allowOwnerProfile?: boolean;
  readonly privateKey?: string;
}

/**
 * Copy only the identity fields allowed in a public result. Keeping this
 * projection centralized prevents a profile/runtime implementation from
 * accidentally smuggling execution material into an envelope.
 */
export function safeOperationContextSummary(
  summary: OperationContextSummary,
): OperationContextSummary {
  return {
    profile: summary.profile,
    host: summary.host,
    posture: summary.posture,
    ...(summary.operatorType === undefined
      ? {}
      : { operatorType: summary.operatorType }),
    ...(summary.principalDid === undefined
      ? {}
      : { principalDid: summary.principalDid }),
    ...(summary.sessionDid === undefined ? {} : { sessionDid: summary.sessionDid }),
    ...(summary.ownerDid === undefined ? {} : { ownerDid: summary.ownerDid }),
    ...(summary.space === undefined ? {} : { space: summary.space }),
  };
}
