import type { Json } from "../encryption/canonical";

export {
  ComputeError,
  mapNodeComputeError,
  type ComputeErrorCode,
  type ComputeErrorExtra,
  type ComputeErrorInit,
} from "@tinycloud/sdk-services/internal/compute-error";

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

export type ComputeTier = "free" | "paid" | "local-sovereign";

export type DailyCallLimit = { readonly limited: number } | "unlimited";

export type FuelLimit = { readonly metered: number } | "unmetered";

export interface ComputeLimits {
  readonly tier: ComputeTier;
  readonly dailyCalls: DailyCallLimit;
  readonly maxFuel: FuelLimit;
  readonly maxDurationMs: number;
  readonly maxMemoryBytes: number;
  readonly maxTableElements: number;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly maxArtifactBytes: number;
  readonly maxRandomBytes: number;
  readonly maxHostCalls: number;
  readonly maxHostRequestBytes: number;
  readonly maxHostResponseBytes: number;
  readonly maxSqlQueries: number;
  readonly maxSqlRows: number;
  readonly maxKvGets: number;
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
  readonly proofs?: readonly string[];
  readonly caveats?: Readonly<Record<string, unknown>>;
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
  readonly ownerDid?: string;
  readonly keyPath: string;
  readonly proofs?: readonly string[];
  readonly caveats?: Readonly<Record<string, unknown>>;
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
