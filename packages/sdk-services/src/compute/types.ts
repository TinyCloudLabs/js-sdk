import type { Json } from "../encryption/canonical";

export const COMPUTE_FEATURE = "compute-v1" as const;
export const COMPUTE_SIGNING_FEATURE = "signing-keys-v1" as const;

export const COMPUTE_DEPLOY_ABILITY = "tinycloud.compute/deploy" as const;
export const COMPUTE_BIND_ABILITY = "tinycloud.compute/bind" as const;
export const COMPUTE_EXECUTE_ABILITY = "tinycloud.compute/execute" as const;
export const COMPUTE_LIST_ABILITY = "tinycloud.compute/list" as const;
export const SPACE_HOST_ABILITY = "tinycloud.space/host" as const;

export const COMPUTE_ROOT_PROFILE_FACT_KEY = "xyz.tinycloud.compute/root-profile" as const;
export const COMPUTE_BINDING_ROOT_PROFILE = "compute-binding-root/v1" as const;

export const COMPUTE_RECEIPT_SCHEMA = "tinycloud.compute/receipt/v1" as const;
export const COMPUTE_RECEIPT_DOMAIN = "tinycloud.compute/receipt/v1\0" as const;
export const SIGNED_COMPUTE_RECEIPT_DOMAIN = "xyz.tinycloud.compute/ExecutionReceipt/v1" as const;
export const SIGNED_COMPUTE_RECEIPT_TYPE = "xyz.tinycloud.compute/receipt/v1" as const;

const PKH_DID_IN_TEXT_RE = /did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}/g;
const ETH_ADDRESS_IN_TEXT_RE = /0x[0-9a-fA-F]{40}/g;
const TEXT_NODE_ERROR_RE = /^([a-z][a-z0-9_]*):\s?([\s\S]*)$/;
const MAX_NODE_CODE_CHARS = 64;
const MAX_ECHO_CHARS = 180;

export type ComputeErrorCode =
  | "COMPUTE_UNSUPPORTED"
  | "SIGNING_KEYS_UNSUPPORTED"
  | "NODE_IDENTITY_MISMATCH"
  | "INVALID_INPUT"
  | "INVALID_SPACE"
  | "INVALID_AUDIENCE"
  | "WITNESS_AUDIENCE_FORBIDDEN"
  | "INVALID_RESPONSE"
  | "RECEIPT_INVALID"
  | "ARTIFACT_CID_MISMATCH"
  | "CONFIRMATION_REQUIRED"
  | "RATE_LIMITED"
  | "PERMISSION_DENIED"
  | "NOT_FOUND"
  | "PRESENTATION_UNAVAILABLE"
  | "NODE_ERROR";

function redactSensitive(text: string): string {
  return text
    .replace(PKH_DID_IN_TEXT_RE, "[redacted-did]")
    .replace(ETH_ADDRESS_IN_TEXT_RE, "[redacted-address]");
}

function escapeNonPrintable(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    out += code >= 0x20 && code <= 0x7e ? ch : `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return out;
}

function safeEcho(value: unknown): string {
  const clean = redactSensitive(String(value));
  const chars = Array.from(clean);
  const clipped =
    chars.length > MAX_ECHO_CHARS ? `${chars.slice(0, MAX_ECHO_CHARS).join("")}...` : clean;
  return escapeNonPrintable(clipped);
}

export interface ComputeErrorInit {
  status?: number;
  nodeCode?: string;
  detail?: string;
  cause?: unknown;
}

export class ComputeError extends Error {
  readonly code: ComputeErrorCode;
  readonly status?: number;
  readonly nodeCode?: string;
  readonly detail?: string;

  constructor(code: ComputeErrorCode, message: string, init: ComputeErrorInit = {}) {
    super(
      escapeNonPrintable(redactSensitive(message)),
      init.cause === undefined ? undefined : { cause: init.cause },
    );
    this.name = "ComputeError";
    this.code = code;
    if (init.status !== undefined) this.status = init.status;
    if (init.nodeCode !== undefined) {
      this.nodeCode = escapeNonPrintable(redactSensitive(init.nodeCode)).slice(
        0,
        MAX_NODE_CODE_CHARS,
      );
    }
    if (init.detail !== undefined) this.detail = safeEcho(init.detail);
  }
}

const NODE_CODE_MAP: Readonly<Record<string, ComputeErrorCode>> = Object.assign(
  Object.create(null) as Record<string, ComputeErrorCode>,
  {
    artifact_cid_mismatch: "ARTIFACT_CID_MISMATCH",
    custom_code_confirmation_required: "CONFIRMATION_REQUIRED",
    presentation_unavailable: "PRESENTATION_UNAVAILABLE",
    daily_quota_exceeded: "RATE_LIMITED",
    quota_exceeded: "RATE_LIMITED",
    witness_audience_forbidden: "WITNESS_AUDIENCE_FORBIDDEN",
    owner_required: "PERMISSION_DENIED",
    invalid_input: "INVALID_INPUT",
    invalid_space: "INVALID_SPACE",
  },
);

/** Maps JSON `{ error, message }` or `<code>: <detail>` node errors to {@link ComputeError}. */
export function mapNodeComputeError(status: number, bodyText: string, context: string): ComputeError {
  const trimmed = bodyText.trim();
  let rawCode: string | undefined;
  let rawMessage: string | undefined;

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; message?: unknown };
      if (typeof parsed.error === "string" && parsed.error.length > 0) {
        rawCode = parsed.error;
      }
      if (typeof parsed.message === "string" && parsed.message.length > 0) {
        rawMessage = parsed.message;
      }
    } catch {
      // Fall through to text parser
    }
  }
  if (rawCode === undefined) {
    const match = TEXT_NODE_ERROR_RE.exec(trimmed);
    if (match) {
      rawCode = match[1];
      rawMessage = match[2];
    } else if (trimmed.length > 0) {
      rawMessage = trimmed;
    }
  }

  const nodeCode = rawCode ? escapeNonPrintable(redactSensitive(rawCode)).slice(0, MAX_NODE_CODE_CHARS) : undefined;
  const detail = rawMessage && rawMessage.length > 0 ? safeEcho(rawMessage) : undefined;
  const init: ComputeErrorInit = {
    status,
    ...(nodeCode !== undefined ? { nodeCode } : {}),
    ...(detail !== undefined ? { detail } : {}),
  };

  if (nodeCode && NODE_CODE_MAP[nodeCode]) {
    return new ComputeError(NODE_CODE_MAP[nodeCode]!, `${context}: ${nodeCode}`, init);
  }
  if (status === 404) {
    return new ComputeError("NOT_FOUND", `${context}: not found`, init);
  }
  if (status === 429) {
    return new ComputeError("RATE_LIMITED", `${context}: rate limit exceeded`, init);
  }
  if (status === 401 || status === 403) {
    return new ComputeError("PERMISSION_DENIED", `${context}: permission denied (${status})`, init);
  }
  if (status === 400 || status === 422) {
    return new ComputeError("INVALID_INPUT", `${context}: invalid request (${status})`, init);
  }
  return new ComputeError("NODE_ERROR", `${context}: node responded ${status}`, init);
}

export interface ComputeLimits {
  readonly maxFuel: number;
  readonly maxDurationMs: number;
  readonly maxMemoryBytes: number;
  readonly maxArtifactBytes: number;
  readonly maxPrecompiledBytes: number;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly maxDailyCalls: number;
  readonly maxSqlQueries: number;
  readonly maxSqlRows: number;
  readonly maxKvGets: number;
  readonly maxKvValueBytes: number;
}

export interface ResourceRequest {
  readonly maxFuel?: number;
  readonly maxDurationMs?: number;
  readonly maxMemoryBytes?: number;
  readonly maxOutputBytes?: number;
  readonly maxDailyCalls?: number;
  readonly maxSqlQueries?: number;
  readonly maxKvGets?: number;
}

export type ComputeProvenance =
  | { readonly kind: "custom" }
  | { readonly kind: "template"; readonly templateId: string };

export type ComputeRouting = {
  readonly mode: "pinned-primary";
  readonly primary: string;
};

export interface CustomCodeConfirmation {
  readonly functionCid: string;
  readonly outputSchemaHashHex: string;
  readonly confirmedBy: string;
}

export interface ComputeInfoSummary {
  readonly nodeId: string;
  readonly features: readonly string[];
  readonly profile?: string;
  readonly executionTier?: string;
  readonly networkIsolation?: string;
  readonly credentialBinding?: string;
  readonly tiers?: readonly ComputeLimits[];
  readonly receiptSignerDid?: string;
  readonly receiptPublicKey?: string;
}

export interface ComputeInvocationInput {
  readonly targetNode: string;
  readonly resource: string;
  readonly action: string;
  readonly facts?: readonly Record<string, unknown>[];
  readonly caveats?: Readonly<Record<string, unknown>>;
  readonly proofs?: readonly string[];
  readonly directOwnerOnly?: boolean;
}

export interface ComputeClientConfig {
  readonly host: string;
  readonly resolveNode?: (
    spaceOrOwner: string,
  ) => Promise<{ url: string; nodeDid: string }>;
  readonly fetch: typeof fetch;
  readonly defaultSpace?: () => string;
  readonly defaultOwnerDid?: () => string;
  readonly signInvocation: (
    input: ComputeInvocationInput,
  ) => Promise<{ authorization: string; invocationCid?: string }>;
  readonly witnessOrigins?: readonly string[];
}

export interface ComputeCallOptions {
  readonly space?: string;
  readonly ownerDid?: string;
}

export interface DeployArtifactOptions extends ComputeCallOptions {
  readonly functionCid?: string;
}

export interface PutArtifactResponse {
  readonly cid: string;
  readonly sizeBytes: number;
  readonly tier: string;
  readonly precompiledBlake3Hex: string;
}

export interface BindingManifestInput {
  readonly space?: string;
  readonly bindingId?: string;
  readonly functionCid: string;
  readonly outputSchema: Json;
  readonly inputSchema?: Json;
  readonly provenance?: ComputeProvenance;
  readonly routing?: ComputeRouting;
  readonly resourceLimits?: ResourceRequest;
  readonly readsPresentation?: boolean;
  readonly credentialPolicy?: CredentialBindingPolicy;
}

export interface PutBindingInput {
  readonly manifest: BindingManifestInput;
  readonly bindingRoot: string;
  readonly confirmation?: CustomCodeConfirmation;
}

export interface PutBindingResponse {
  readonly bindingId: string;
  readonly spaceAlias: string;
  readonly invokePath: string;
  readonly functionCid: string;
  readonly outputSchemaHashHex: string;
  readonly bindingRootCid: string;
  readonly limits: ComputeLimits;
}

export interface BindingSummary {
  readonly bindingId: string;
  readonly spaceAlias: string;
  readonly invokePath: string;
  readonly functionCid: string;
  readonly outputSchemaHashHex: string;
  readonly bindingRootCid: string;
  readonly manifest: Json;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ComputeExecutionReceiptSignature {
  readonly suite: "Ed25519";
  readonly signerDid: string;
  readonly value: string;
}

export interface ComputeExecutionReceipt {
  readonly schema: typeof COMPUTE_RECEIPT_SCHEMA;
  readonly space: string;
  readonly bindingId: string;
  readonly functionCid: string;
  readonly outputSchemaHashHex: string;
  readonly inputDigestHex: string;
  readonly outputDigestHex: string;
  readonly invokedAt: string;
  readonly nodeDid: string;
  readonly signature: ComputeExecutionReceiptSignature;
  readonly [key: string]: unknown;
}

export interface InvokeBindingOptions {
  readonly space?: string;
  readonly capabilityResource?: string;
  readonly proofs?: readonly string[];
  readonly caveats?: Readonly<Record<string, unknown>>;
  readonly verifyReceipt?: boolean;
  readonly expectedFunctionCid?: string;
  readonly expectedOutputSchemaHashHex?: string;
}

export interface InvokeBindingResponse<TOutput = Json> {
  readonly output: TOutput;
  readonly receipt: ComputeExecutionReceipt;
}

export interface CredentialBindingPolicy {
  readonly allowedDisclosures: readonly string[];
  readonly allowedAudiences: readonly string[];
  readonly credentialProfile: string;
  readonly credentialType: string;
  readonly maxTtlSeconds: number;
  readonly maxInvocations: number;
}

export interface CreateComputeAliasOptions extends ComputeCallOptions {
  readonly authResource?: string;
  readonly authAction?: string;
  readonly proofs?: readonly string[];
}

export interface ComputeAliasView {
  readonly alias: string;
  readonly appDid: string;
}

export interface PutCredentialBindingInput {
  readonly keyPath: string;
  readonly credentialKvPath?: string;
  readonly wasm?: Uint8Array;
  readonly wasmBase64?: string;
  readonly functionCid?: string;
  readonly outputSchema: Json;
  readonly credentialPolicy: CredentialBindingPolicy;
  readonly inputSchema?: Json;
  readonly routing?: ComputeRouting;
  readonly provenance?: ComputeProvenance;
  readonly resourceLimits?: ResourceRequest;
  readonly confirmation?: CustomCodeConfirmation;
}

export interface PutCredentialBindingResponse {
  readonly space: string;
  readonly bindingId: string;
  readonly ownerDid: string;
  readonly keyPath: string;
  readonly credentialKvPath: string;
  readonly functionCid: string;
  readonly outputSchemaHashHex: string;
  readonly limits: ComputeLimits;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PresentCredentialInput {
  readonly audience: string;
  readonly nonce: string;
  readonly requestedDisclosures?: readonly string[];
  readonly ttlSecs?: number;
  readonly input?: Json;
  readonly receiptNonce?: string;
}

export interface PresentCredentialOptions {
  readonly ownerDid: string;
  readonly keyPath: string;
  readonly proofs?: readonly string[];
  readonly verifyReceipt?: boolean;
  readonly expectedFunctionCid?: string;
}

export interface SignedComputeReceiptPayload {
  readonly type: typeof SIGNED_COMPUTE_RECEIPT_TYPE;
  readonly space: string;
  readonly bindingId: string;
  readonly functionCid: string;
  readonly outputHash: string;
  readonly issuedAt: number;
  readonly nodeDid: string;
  readonly signerDid: string;
  readonly nonce: string;
}

export interface SignedComputeReceipt {
  readonly domain: typeof SIGNED_COMPUTE_RECEIPT_DOMAIN;
  readonly payload: SignedComputeReceiptPayload;
  readonly signature: string;
}

export interface PresentCredentialResponse<TOutput = Json> {
  readonly claims: Record<string, Json>;
  readonly output: TOutput;
  readonly outputHash: string;
  readonly presentationJwt: string;
  readonly holderDid: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly receipt: SignedComputeReceipt;
}
