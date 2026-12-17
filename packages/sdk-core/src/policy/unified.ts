import { sha256 } from "@noble/hashes/sha256";
import { blake3 } from "@noble/hashes/blake3";
import { ed25519 } from "@noble/curves/ed25519";
import { CID } from "multiformats/cid";
import { base58btc } from "multiformats/bases/base58";
import { create as createDigest } from "multiformats/hashes/digest";
import { z } from "zod";
// The longest window a policy root may have (a policy session never outlives its roots, so this also bounds every session and descendant): one shared definition.
import { POLICY_ROOT_MAX_LIFETIME_SECONDS as MAX_POLICY_ROOT_SECONDS } from "@tinycloud/share-envelope";
import { parseEncryptionResource as parseNamedEncryptionResource } from "@tinycloud/sdk-services";
import type { FetchFunction, ResourceTransport } from "@tinycloud/sdk-services";
import { jcsCanonicalize } from "./jcs";
import { httpResponseError } from "../http-error";
import { getAddress } from "../evm";

export const POLICY_V1_SCHEMA = "xyz.tinycloud.policy/policy/v1" as const;
export const POLICY_CAPABILITY_V1_SCHEMA =
  "xyz.tinycloud.policy/capability/v1" as const;
export const POLICY_ENFORCEMENT_DELEGATION_V2_SCHEMA =
  "xyz.tinycloud.policy/enforcement-delegation/v2" as const;
export const ATTESTED_ENFORCER_BINDING_V2_SCHEMA =
  "xyz.tinycloud.policy/attested-enforcer/v2" as const;
export const ROOT_STATUS_CHECKPOINT_V1_SCHEMA =
  "xyz.tinycloud.policy/root-status/v1" as const;
export const ROOT_REVOCATION_V1_SCHEMA =
  "xyz.tinycloud.policy/root-revocation/v1" as const;
export const POLICY_SESSION_UCAN_V1_PROFILE = "policy-session-ucan/v1" as const;

export const POLICY_V1_DOMAIN = "xyz.tinycloud.policy/policy/v1\0";
export const POLICY_CAPABILITY_V1_DOMAIN =
  "xyz.tinycloud.policy/PolicyCapability/v1\0";
export const CONTENT_SOURCE_V1_DOMAIN =
  "xyz.tinycloud.policy/ContentSource/v1\0";
export const NATIVE_PROJECTION_V1_DOMAIN =
  "xyz.tinycloud.policy/NativeProjection/v1\0";
export const ROOT_STATUS_V1_DOMAIN =
  "xyz.tinycloud.policy/RootStatusCheckpoint/v1\0";
export const ROOT_STATUS_RENEWAL_V1_DOMAIN =
  "xyz.tinycloud.policy/RootStatusRenewal/v1\0";
export const ROOT_REVOCATION_V1_DOMAIN =
  "xyz.tinycloud.policy/RootRevocation/v1\0";

export const LAST_V2_CREATE_AT = "2026-09-30T00:00:00Z" as const;
export const MAX_LEGACY_ENVELOPE_EXPIRES_AT = "2026-12-29T00:00:00Z" as const;
export const LAST_V2_READ_AT = "2027-01-05T00:00:00Z" as const;

export type UnifiedResourceSelector = "exact" | "prefix";

/**
 * Selector of a ceiling entry. `writer-prefix` grants each admitted account
 * only its own folder `<resource>/<0x EIP-55 address>[/...]`; the node binds
 * the folder to the authenticated account at mint.
 */
export type UnifiedCapabilitySelector = UnifiedResourceSelector | "writer-prefix";

export const WRITER_PREFIX_SELECTOR = "writer-prefix" as const;
export const WRITER_PREFIX_CAVEAT_TYPE = "xyz.tinycloud.resource/writer-prefix" as const;

export type UnifiedKvAction =
  | "tinycloud.kv/del"
  | "tinycloud.kv/get"
  | "tinycloud.kv/list"
  | "tinycloud.kv/metadata"
  | "tinycloud.kv/put";

export interface UnifiedKvCapability {
  readonly kind: "kv";
  readonly resource: string;
  readonly selector: UnifiedCapabilitySelector;
  readonly actions: readonly UnifiedKvAction[];
}

export interface UnifiedEncryptionCapability {
  readonly kind: "encryption";
  readonly resource: string;
  readonly action: "tinycloud.encryption/decrypt";
}

export type UnifiedPolicyCapability =
  | UnifiedKvCapability
  | UnifiedEncryptionCapability;

export interface UnifiedNativeCapability {
  readonly service: "tinycloud.kv" | "tinycloud.encryption";
  readonly space: string;
  readonly path: string;
  readonly actions: readonly string[];
  readonly caveat?: Readonly<Record<string, string>>;
}

export interface UnifiedContentSource {
  readonly shareId: string;
  readonly kvResource: string;
  readonly selector: UnifiedResourceSelector;
  readonly encryptionNetwork: string;
  readonly encryptionKeyPath?: string;
  readonly encryptedSymmetricKeyDigestHex: string;
  readonly keyVersion: number;
  readonly mode: "mutable" | "immutable";
  readonly initialCiphertextDigestHex?: string;
}

export interface UnifiedPolicyV1 {
  readonly schema: typeof POLICY_V1_SCHEMA;
  readonly policyId: string;
  readonly ownerDid: string;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly contentSource: UnifiedContentSource;
  readonly capabilityCeiling: readonly UnifiedPolicyCapability[];
  readonly signature: {
    readonly suite: string;
    readonly signerDid: string;
    readonly value: string;
  };
}

export interface PolicyRootV3 {
  readonly cid: string;
  readonly authorization: string;
}

export interface RegisterPolicyV3Input {
  readonly nodeOrigin: string;
  readonly policyCid: string;
  readonly policy: Readonly<Record<string, unknown>>;
  readonly policyRoot: PolicyRootV3;
  readonly enforcementRoot: PolicyRootV3;
  readonly contentSourceDigestHex: string;
  readonly nativeProjectionHashHex: string;
  readonly rootExpiresAt: string;
  readonly enforcerDid: string;
  readonly expectedNodeAudience: string;
  readonly fetch?: FetchFunction;
  readonly signal?: AbortSignal;
}

export interface AttestedEnforcerBindingV2 {
  readonly schema: "xyz.tinycloud.policy/attested-enforcer/v2";
  readonly enforcerDid: string;
  readonly nodeAudience: string;
  readonly attestationBindingDigestHex: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly signature: {
    readonly suite: "Ed25519";
    readonly signerDid: string;
    readonly value: string;
  };
}

export interface RegisterPolicyV3Receipt {
  readonly policyCid: string;
  readonly policyRootCid: string;
  readonly enforcementRootCid: string;
  readonly attestedEnforcerBinding: AttestedEnforcerBindingV2;
}

export type PolicySessionUcanFactV1 = Readonly<Record<string, unknown>> & {
  /** Present only on accountless PolicyCredentialPresentation/v4 admissions. */
  readonly credentialIdAuditDigestHex?: string;
  /** Present only on accountless PolicyCredentialPresentation/v4 admissions. */
  readonly presentationJtiAuditDigestHex?: string;
};

export interface PolicySessionUcanV1 {
  readonly authorization: string;
  readonly cid: string;
  readonly iss: string;
  readonly aud: string;
  readonly prf: readonly [string, string];
  readonly att: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
  readonly nbf: number;
  readonly exp: number;
  readonly nnc: string;
  readonly fact: PolicySessionUcanFactV1;
}

export interface PolicyChallengeV3 {
  readonly challengeId: string;
  readonly nonce: string;
  readonly policyCid: string;
  readonly recipientDid: string;
  readonly expiresAt?: string;
  readonly nodeAudience?: string;
  readonly [key: string]: unknown;
}

export async function requestPolicyChallengeV3(input: {
  readonly nodeOrigin: string;
  /**
   * Policy control routes are part of the recipient's TinyCloud Node.  This is
   * deliberately a path, not a second origin: applications must not send a
   * credential presentation to a separately discovered policy service.
   */
  readonly policyRuntimePath?: string;
  readonly policyCid: string;
  readonly recipientDid: string;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}): Promise<PolicyChallengeV3> {
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const policyRuntimePath = policyRuntimeBasePath(input.policyRuntimePath);
  const response = await fetchFn(new URL(`${policyRuntimePath}/challenges`, input.nodeOrigin), {
    method: "POST",
    redirect: "error",
    signal: input.signal,
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ policyCid: input.policyCid, recipientDid: input.recipientDid, requestedCapabilities: input.requestedCapabilities.map(normalizeUnifiedPolicyCapability) }),
  });
  if (!response.ok) throw await httpResponseError(response, "policy challenge rejected");
  const value = object(await response.json(), "policy challenge") as PolicyChallengeV3;
  if (typeof value.challengeId !== "string" || typeof value.nonce !== "string" || value.policyCid !== input.policyCid || value.recipientDid !== input.recipientDid)
    throw new Error("policy challenge binding is invalid");
  return value;
}

function policyRuntimeBasePath(value: string | undefined): string {
  const path = value ?? "/policy/v3";
  if (!/^\/policy(?:\/[a-z0-9-]+)*$/.test(path)) {
    throw new Error("policy runtime path is invalid");
  }
  return path;
}

export async function mintPolicySessionV3(input: {
  readonly nodeOrigin: string;
  readonly policyCid: string;
  readonly policyRootCid: string;
  readonly enforcementRootCid: string;
  readonly recipientDid: string;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly expectedFacts?: Readonly<Record<string, string | number>>;
  readonly claim: Readonly<Record<string, unknown>>;
  readonly presentation: Readonly<Record<string, unknown>>;
  readonly challenge?: PolicyChallengeV3;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}): Promise<PolicySessionUcanV1> {
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const challenge = input.challenge ?? await requestPolicyChallengeV3(input);
  if (challenge.policyCid !== input.policyCid || challenge.recipientDid !== input.recipientDid)
    throw new Error("policy challenge binding is invalid");
  const response = await fetchFn(new URL("/policy/v3/delegations", input.nodeOrigin), {
    method: "POST",
    redirect: "error",
    signal: input.signal,
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ policyCid: input.policyCid, challengeId: challenge.challengeId, nonce: challenge.nonce, claim: input.claim, presentation: input.presentation }),
  });
  if (!response.ok) throw await httpResponseError(response, "policy delegation rejected");
  const value = object(await response.json(), "policy delegation");
  if (value.admitted !== true || typeof value.sessionCid !== "string" || typeof value.authorization !== "string")
    throw new Error("policy delegation response is invalid");
  const session = parsePolicySessionUcan(value.authorization, [input.policyRootCid, input.enforcementRootCid]);
  const expectedAttenuation = compactAttenuationForPolicyCapabilities(input.requestedCapabilities);
  if (session.cid !== value.sessionCid
    || session.aud !== input.recipientDid
    || session.fact.policyCid !== input.policyCid
    || session.fact.recipientDid !== input.recipientDid
    || session.fact.policyDelegationCid !== input.policyRootCid
    || session.fact.enforcementDelegationCid !== input.enforcementRootCid
    || jcsCanonicalize(session.att) !== jcsCanonicalize(expectedAttenuation)
    || Object.entries(input.expectedFacts ?? {}).some(([key, expected]) => session.fact[key] !== expected))
    throw new Error("policy delegation signed binding is invalid");
  return session;
}

/**
 * The compact attenuation of a capability list, as the owner roots and policy
 * sessions carry it. Entries naming the same resource merge into one map when
 * their caveats are identical and their actions do not overlap; anything else
 * is refused with `capability-duplicate`. A writer-prefix entry is carried as
 * a prefix grant on its resource (the node narrows it per writer at mint).
 */
export function compactAttenuationForPolicyCapabilities(
  input: readonly UnifiedPolicyCapability[],
): Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>> {
  const attenuation: Record<string, Record<string, readonly unknown[]>> = {};
  for (const raw of input) {
    const capability = normalizeUnifiedPolicyCapability(raw);
    const abilities: Record<string, readonly unknown[]> = capability.kind === "encryption"
      ? { [capability.action]: [{}] }
      : Object.fromEntries(capability.actions.map((action) => [action, [{
          type: "xyz.tinycloud.resource/selector",
          kind: capability.selector === WRITER_PREFIX_SELECTOR ? "prefix" : capability.selector,
          value: capability.resource,
        }]]));
    const existing = attenuation[capability.resource];
    if (existing === undefined) {
      attenuation[capability.resource] = abilities;
      continue;
    }
    const caveats = (map: Record<string, readonly unknown[]>) => new Set(Object.values(map).map((value) => jcsCanonicalize(value)));
    const merged = new Set([...caveats(existing), ...caveats(abilities)]);
    if (merged.size !== 1 || Object.keys(abilities).some((action) => existing[action] !== undefined))
      throw new Error("capability-duplicate");
    attenuation[capability.resource] = { ...existing, ...abilities };
  }
  return attenuation;
}

export interface PolicyRootStatusV3 {
  readonly rootCid: string;
  readonly state: "active" | "revoked";
  readonly checkpoint: Readonly<Record<string, unknown>>;
  readonly revocation?: Readonly<Record<string, unknown>>;
}

export function verifyPolicyRootStatusCheckpointV3(input: {
  readonly rootCid: string;
  readonly checkpoint: Readonly<Record<string, unknown>>;
  readonly expectedNodeAudience?: string;
  readonly now?: Date;
}): boolean {
  const checkpoint = input.checkpoint;
  const allowed = new Set(["schema", "targetCid", "targetRole", "ownerDid", "nodeAudience", "state", "sequence", "checkedAt", "freshUntil", "revokedAt", "revocationCid", "previousCheckpointDigestHex", "issuerDid", "signature"]);
  if (Object.keys(checkpoint).some((key) => !allowed.has(key))
    || checkpoint.schema !== ROOT_STATUS_CHECKPOINT_V1_SCHEMA
    || checkpoint.targetCid !== input.rootCid
    || (checkpoint.targetRole !== "policy-authority" && checkpoint.targetRole !== "policy-enforcement")
    || (checkpoint.state !== "active" && checkpoint.state !== "revoked")
    || typeof checkpoint.ownerDid !== "string"
    || typeof checkpoint.nodeAudience !== "string"
    || checkpoint.issuerDid !== checkpoint.nodeAudience
    || (input.expectedNodeAudience !== undefined && checkpoint.nodeAudience !== input.expectedNodeAudience)
    || !Number.isInteger(checkpoint.sequence)
    || (checkpoint.sequence as number) < 1
    || typeof checkpoint.checkedAt !== "string"
    || typeof checkpoint.freshUntil !== "string") return false;
  const checkedAt = Date.parse(checkpoint.checkedAt as string);
  const freshUntil = Date.parse(checkpoint.freshUntil as string);
  const now = (input.now ?? new Date()).getTime();
  if (!Number.isFinite(checkedAt) || !Number.isFinite(freshUntil)
    || freshUntil < now || freshUntil <= checkedAt || freshUntil - checkedAt > 300_000) return false;
  if ((checkpoint.sequence === 1) !== (checkpoint.previousCheckpointDigestHex === undefined)) return false;
  if (checkpoint.sequence !== 1 && (typeof checkpoint.previousCheckpointDigestHex !== "string" || !/^[0-9a-f]{64}$/.test(checkpoint.previousCheckpointDigestHex))) return false;
  if (checkpoint.state === "active" && (checkpoint.revokedAt !== undefined || checkpoint.revocationCid !== undefined)) return false;
  if (checkpoint.state === "revoked" && (typeof checkpoint.revokedAt !== "string" || typeof checkpoint.revocationCid !== "string")) return false;
  const signature = checkpoint.signature;
  if (!isRecordValue(signature) || Object.keys(signature).length !== 3 || signature.suite !== "Ed25519" || signature.signerDid !== checkpoint.issuerDid || typeof signature.value !== "string") return false;
  try {
    const principal = (checkpoint.issuerDid as string).split("#", 1)[0]!;
    const didMaterial = principal.startsWith("did:key:") ? base58btc.decode(principal.slice("did:key:".length)) : new Uint8Array();
    if (didMaterial.length !== 34 || didMaterial[0] !== 0xed || didMaterial[1] !== 0x01) return false;
    const unsigned = { ...checkpoint } as Record<string, unknown>;
    delete unsigned.signature;
    return ed25519.verify(
      decodeBase64Url(signature.value),
      sha256(new TextEncoder().encode(ROOT_STATUS_V1_DOMAIN + jcsCanonicalize(unsigned))),
      didMaterial.slice(2),
    );
  } catch {
    return false;
  }
}

export async function getPolicyRootStatusV3(input: {
  readonly nodeOrigin: string;
  readonly rootCid: string;
  readonly expectedNodeAudience?: string;
  readonly expectedEnforcerDid?: string;
  readonly now?: Date;
  readonly fetch?: typeof fetch;
}): Promise<PolicyRootStatusV3> {
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const response = await fetchFn(new URL(`/policy/v3/status/${encodeURIComponent(input.rootCid)}`, input.nodeOrigin), {
    method: "GET",
    redirect: "error",
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw await httpResponseError(response, "policy root status rejected");
  const value = object(await response.json(), "policy root status");
  const checkpoint = object(value.checkpoint, "policy root checkpoint");
  if (value.rootCid !== input.rootCid
    || (value.state !== "active" && value.state !== "revoked")
    || value.state !== checkpoint.state
    || !verifyPolicyRootStatusCheckpointV3({ rootCid: input.rootCid, checkpoint, expectedNodeAudience: input.expectedNodeAudience, now: input.now }))
    throw new Error("policy root status binding is invalid");
  const revocation = value.revocation === undefined ? undefined : object(value.revocation, "policy root revocation");
  if ((value.state === "revoked") !== (revocation !== undefined)
    || revocation !== undefined && !verifyPolicyRootRevocationV3({
      rootCid: input.rootCid,
      checkpoint,
      revocation,
      expectedEnforcerDid: input.expectedEnforcerDid,
    })) throw new Error("policy root status revocation evidence is invalid");
  return { rootCid: input.rootCid, state: value.state, checkpoint, ...(revocation === undefined ? {} : { revocation }) };
}

export function verifyPolicyRootRevocationV3(input: {
  readonly rootCid: string;
  readonly checkpoint: Readonly<Record<string, unknown>>;
  readonly revocation: Readonly<Record<string, unknown>>;
  readonly expectedEnforcerDid?: string;
}): boolean {
  const value = input.revocation;
  const allowed = ["schema", "targetCid", "targetRole", "ownerDid", "nodeAudience", "revokedAt", "reason", "issuerDid", "signature"];
  if (Object.keys(value).length !== allowed.length || Object.keys(value).some((key) => !allowed.includes(key))
    || value.schema !== ROOT_REVOCATION_V1_SCHEMA
    || value.targetCid !== input.rootCid
    || value.targetRole !== input.checkpoint.targetRole
    || value.ownerDid !== input.checkpoint.ownerDid
    || value.nodeAudience !== input.checkpoint.nodeAudience
    || value.revokedAt !== input.checkpoint.revokedAt
    || typeof value.reason !== "string" || value.reason.length === 0
    || typeof value.issuerDid !== "string") return false;
  const authorized = value.issuerDid === value.ownerDid
    || value.targetRole === "policy-enforcement" && value.issuerDid === input.expectedEnforcerDid;
  if (!authorized) return false;
  const signature = value.signature;
  if (!isRecordValue(signature) || Object.keys(signature).length !== 3 || signature.suite !== "Ed25519" || signature.signerDid !== value.issuerDid || typeof signature.value !== "string") return false;
  try {
    const principal = (value.issuerDid as string).split("#", 1)[0]!;
    const didMaterial = principal.startsWith("did:key:") ? base58btc.decode(principal.slice("did:key:".length)) : new Uint8Array();
    if (didMaterial.length !== 34 || didMaterial[0] !== 0xed || didMaterial[1] !== 0x01) return false;
    const unsigned = { ...value } as Record<string, unknown>;
    delete unsigned.signature;
    const digest = sha256(new TextEncoder().encode(ROOT_REVOCATION_V1_DOMAIN + jcsCanonicalize(unsigned)));
    return input.checkpoint.revocationCid === hex(digest)
      && ed25519.verify(decodeBase64Url(signature.value), digest, didMaterial.slice(2));
  } catch {
    return false;
  }
}

export async function renewPolicyRootStatusV3(input: {
  readonly nodeOrigin: string;
  readonly rootCid: string;
  readonly ownerDid: string;
  readonly nodeAudience: string;
  readonly sign: (digest: Uint8Array) => Promise<Uint8Array>;
  readonly now?: Date;
  readonly nonce?: string;
  readonly fetch?: typeof fetch;
}): Promise<Readonly<Record<string, unknown>>> {
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const current = await getPolicyRootStatusV3({ nodeOrigin: input.nodeOrigin, rootCid: input.rootCid, expectedNodeAudience: input.nodeAudience, now: input.now, fetch: fetchFn });
  if (current.state !== "active" || current.checkpoint.ownerDid !== input.ownerDid || current.checkpoint.nodeAudience !== input.nodeAudience || current.checkpoint.state !== "active" || !Number.isInteger(current.checkpoint.sequence))
    throw new Error("policy root status cannot be renewed");
  const currentUnsigned = { ...current.checkpoint };
  delete currentUnsigned.signature;
  const previousCheckpointDigestHex = hex(sha256(new TextEncoder().encode(ROOT_STATUS_V1_DOMAIN + jcsCanonicalize(currentUnsigned))));
  const unsigned = {
    schema: "xyz.tinycloud.policy/root-status-renewal/v1",
    targetCid: input.rootCid,
    ownerDid: input.ownerDid,
    nodeAudience: input.nodeAudience,
    issuedAt: (input.now ?? new Date()).toISOString(),
    nonce: input.nonce ?? encodeBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    sequence: (current.checkpoint.sequence as number) + 1,
    previousCheckpointDigestHex,
  };
  const signature = await input.sign(sha256(new TextEncoder().encode(ROOT_STATUS_RENEWAL_V1_DOMAIN + jcsCanonicalize(unsigned))));
  if (signature.length !== 64) throw new Error("policy root renewal signature must be Ed25519");
  const response = await fetchFn(new URL("/policy/v3/status", input.nodeOrigin), {
    method: "POST",
    redirect: "error",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ rootCid: input.rootCid, renewal: { ...unsigned, signature: { suite: "Ed25519", signerDid: input.ownerDid, value: encodeBase64Url(signature) } } }),
  });
  if (!response.ok) throw await httpResponseError(response, "policy root renewal rejected");
  return object(await response.json(), "policy root renewal");
}

/**
 * RFC 3339 in whole seconds. The Node refuses a revocation time it can't
 * reproduce exactly, and its formatter drops trailing zeros from the
 * fraction, so a millisecond `toISOString()` such as `.120Z` came back as
 * `.12Z` and was refused about one time in ten (TC-601).
 */
function rfc3339Seconds(value: Date): string {
  return new Date(Math.floor(value.getTime() / 1000) * 1000).toISOString().replace(/\.000Z$/, "Z");
}

/**
 * Without resourceTransport, sends to the nodeOrigin you pass and does not consult the registry.
 * Use Node/Web resource transport for registry routing.
 */
export async function revokePolicyRootV3(input: {
  readonly nodeOrigin: string;
  readonly rootCid: string;
  readonly targetRole: "policy-authority" | "policy-enforcement";
  readonly ownerDid: string;
  readonly issuerDid: string;
  readonly nodeAudience: string;
  readonly reason: string;
  readonly sign: (digest: Uint8Array) => Promise<Uint8Array>;
  readonly now?: Date;
  readonly fetch?: typeof fetch;
  readonly spaceId?: string;
  readonly resourceTransport?: ResourceTransport;
}): Promise<Readonly<Record<string, unknown>>> {
  if (input.reason.length === 0) throw new Error("policy root revocation reason is required");
  const unsigned = {
    schema: ROOT_REVOCATION_V1_SCHEMA,
    targetCid: input.rootCid,
    targetRole: input.targetRole,
    ownerDid: input.ownerDid,
    nodeAudience: input.nodeAudience,
    revokedAt: rfc3339Seconds(input.now ?? new Date()),
    reason: input.reason,
    issuerDid: input.issuerDid,
  };
  const send = async (fetchFn: FetchFunction, nodeOrigin: string) => {
    const signature = await input.sign(sha256(new TextEncoder().encode(ROOT_REVOCATION_V1_DOMAIN + jcsCanonicalize(unsigned))));
    if (signature.length !== 64) throw new Error("policy root revocation signature must be Ed25519");
    return fetchFn(new URL("/revoke", nodeOrigin).toString(), {
      method: "POST",
      redirect: "error",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ revocation: { ...unsigned, signature: { suite: "Ed25519", signerDid: input.issuerDid, value: encodeBase64Url(signature) } } }),
    });
  };
  const response = input.resourceTransport
    ? await input.resourceTransport([{ resource: input.spaceId ?? "", access: "read" }], (target) => send(target.fetch, target.url), { nodeLocal: true, nodeDid: input.nodeAudience })
    : await send(input.fetch ?? globalThis.fetch.bind(globalThis), input.nodeOrigin);
  if (!response.ok) throw await httpResponseError(response, "policy root revocation rejected");
  return object(await response.json(), "policy root revocation");
}

const POLICY_SESSION_FACT_KEYS = [
  "profile",
  "ownerDid",
  "policyId",
  "policyDigestHex",
  "policyCid",
  "policyDelegationCid",
  "enforcementDelegationCid",
  "contentSourceDigestHex",
  "capabilityCeilingHashHex",
  "nativeProjectionHashHex",
  "enforcerDid",
  "nodeAudience",
  "recipientDid",
  "challengeId",
  "claimDigestHex",
  "claimJti",
  "vpDigestHex",
  "credentialEvidenceDigestHex",
  "decisionContextDigestHex",
  "issuanceAuditDigestHex",
  "remainingRedelegationDepth",
] as const;

const POLICY_SESSION_V4_AUDIT_FACT_KEYS = [
  "credentialIdAuditDigestHex",
  "presentationJtiAuditDigestHex",
] as const;

const LOWER_SHA256_HEX = /^[0-9a-f]{64}$/;

const KV_ACTIONS = new Set<string>([
  "tinycloud.kv/del",
  "tinycloud.kv/get",
  "tinycloud.kv/list",
  "tinycloud.kv/metadata",
  "tinycloud.kv/put",
]);

function object(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
): void {
  const keys = new Set(allowed);
  if (Object.keys(value).some((key) => !keys.has(key)))
    throw new Error(`${label} contains an unknown field`);
}

function nonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0)
    throw new Error(`${label} must be a non-empty string`);
  return value;
}

function parseKvResource(resource: string): { space: string; path: string } {
  const marker = resource.indexOf("/kv/");
  const encodedSpace = marker < 1 ? "" : resource.slice(0, marker);
  const legacy = encodedSpace.startsWith("tinycloud://");
  const space = legacy ? encodedSpace.slice("tinycloud://".length) : encodedSpace;
  const path = marker < 1 ? "" : resource.slice(marker + 4);
  if (
    marker < 1 ||
    (legacy
      ? /[:/?#%]/.test(space)
      : !encodedSpace.startsWith("tinycloud:") || /[/?#%]/.test(encodedSpace)) ||
    path.startsWith("/") ||
    path.endsWith("/") ||
    path.includes("//") ||
    path
      .split("/")
      .some((part) => part === "." || part === ".." || part.length === 0)
  ) {
    throw new Error("KV resource is not canonical");
  }
  return { space, path };
}

function parseEncryptionResource(resource: string): void {
  try {
    if (parseNamedEncryptionResource(resource).keyPath?.endsWith("/")) throw new Error("prefix");
  } catch {
    throw new Error("encryption capability is invalid");
  }
}

export function normalizeUnifiedPolicyCapability(
  input: unknown,
): UnifiedPolicyCapability {
  const value = object(input, "capability");
  const kind = nonEmptyString(value.kind, "capability.kind");
  if (kind === "kv") {
    exactKeys(
      value,
      ["kind", "resource", "selector", "actions"],
      "KV capability",
    );
    const resource = nonEmptyString(value.resource, "capability.resource");
    parseKvResource(resource);
    if (value.selector !== "exact" && value.selector !== "prefix" && value.selector !== WRITER_PREFIX_SELECTOR)
      throw new Error("capability.selector is invalid");
    if (!Array.isArray(value.actions) || value.actions.length === 0)
      throw new Error("capability.actions is invalid");
    const actions = value.actions.map((action) =>
      nonEmptyString(action, "capability.actions[]"),
    );
    if (
      new Set(actions).size !== actions.length ||
      actions.some((action) => !KV_ACTIONS.has(action))
    )
      throw new Error("capability.actions is invalid");
    return {
      kind: "kv",
      resource,
      selector: value.selector,
      actions: [...actions].sort() as UnifiedKvCapability["actions"],
    };
  }
  if (kind === "encryption") {
    exactKeys(value, ["kind", "resource", "action"], "encryption capability");
    const resource = nonEmptyString(value.resource, "capability.resource");
    if (value.action !== "tinycloud.encryption/decrypt")
      throw new Error("encryption capability is invalid");
    parseEncryptionResource(resource);
    return {
      kind: "encryption",
      resource,
      action: "tinycloud.encryption/decrypt",
    };
  }
  throw new Error("capability.kind is invalid");
}

export function canonicalizeUnifiedPolicyCapability(
  input: unknown,
): UnifiedPolicyCapability {
  return normalizeUnifiedPolicyCapability(input);
}

export function unifiedPolicyCapabilityDigestHex(input: unknown): string {
  return hex(
    sha256(
      new TextEncoder().encode(
        POLICY_CAPABILITY_V1_DOMAIN +
          jcsCanonicalize(normalizeUnifiedPolicyCapability(input)),
      ),
    ),
  );
}

export function unifiedPolicyCapabilityContains(
  authorityInput: unknown,
  requestedInput: unknown,
): boolean {
  try {
    const authority = normalizeUnifiedPolicyCapability(authorityInput);
    const requested = normalizeUnifiedPolicyCapability(requestedInput);
    if (authority.kind !== requested.kind) return false;
    if (authority.kind === "encryption" && requested.kind === "encryption")
      return (
        authority.resource === requested.resource &&
        authority.action === requested.action
      );
    if (authority.kind !== "kv" || requested.kind !== "kv") return false;
    const { resource: authorized } = authority;
    const { resource: requestedResource } = requested;
    if (requested.selector === WRITER_PREFIX_SELECTOR) return false;
    if (authority.selector === WRITER_PREFIX_SELECTOR) {
      return (
        writerPrefixContains(authorized, requestedResource) &&
        requested.actions.every((action) => authority.actions.includes(action))
      );
    }
    const pathContained =
      authority.selector === "exact"
        ? authorized === requestedResource
        : authorized === requestedResource ||
          requestedResource.startsWith(`${authorized}/`);
    if (
      !pathContained ||
      (authority.selector === "exact" && requested.selector === "prefix")
    )
      return false;
    return requested.actions.every((action) =>
      authority.actions.includes(action),
    );
  } catch {
    return false;
  }
}

/**
 * Whether `resource` lies in one writer folder below a writer-prefix entry:
 * `<entry>/<0x EIP-55 address>[/<rest>]`, no segment empty, `.` or `..`, and
 * no `%`, `\\` or control character. Which writer may use the folder is the
 * node's check: it binds the address to the authenticated account.
 */
export function writerPrefixContains(entryResource: string, resource: string): boolean {
  if (!resource.startsWith(`${entryResource}/`)) return false;
  const rest = resource.slice(entryResource.length + 1);
  const segments = rest.split("/");
  if (
    segments.some((segment) => segment.length === 0 || segment === "." || segment === "..") ||
    // eslint-disable-next-line no-control-regex
    /[%\\\u0000-\u001f\u007f-\u009f]/.test(rest)
  ) return false;
  return isChecksummedEvmAddress(segments[0]!);
}

/** A `0x` address in its EIP-55 form (not all-lowercase unless it has no letters). */
export function isChecksummedEvmAddress(value: string): boolean {
  try {
    return /^0x[0-9a-fA-F]{40}$/.test(value) && getAddress(value) === value;
  } catch {
    return false;
  }
}

export function projectUnifiedPolicyCapability(
  input: unknown,
): UnifiedNativeCapability {
  const capability = normalizeUnifiedPolicyCapability(input);
  if (capability.kind === "encryption") {
    return {
      service: "tinycloud.encryption",
      space: capability.resource,
      path: capability.resource,
      actions: [capability.action],
    };
  }
  const { space, path } = parseKvResource(capability.resource);
  return {
    service: "tinycloud.kv",
    space,
    path,
    actions: [...capability.actions],
    caveat: capability.selector === WRITER_PREFIX_SELECTOR
      ? {
          kind: WRITER_PREFIX_SELECTOR,
          type: WRITER_PREFIX_CAVEAT_TYPE,
          value: capability.resource,
        }
      : {
          type: "xyz.tinycloud.resource/selector",
          kind: capability.selector,
          value: capability.resource,
        },
  };
}

export function projectUnifiedPolicyCapabilities(
  input: readonly unknown[],
): UnifiedNativeCapability[] {
  return input
    .map(projectUnifiedPolicyCapability)
    .sort((left, right) => {
      const a = jcsCanonicalize(left);
      const b = jcsCanonicalize(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
}

export function unifiedNativeProjectionHashHex(
  input: readonly unknown[],
): string {
  return hex(
    sha256(
      new TextEncoder().encode(
        NATIVE_PROJECTION_V1_DOMAIN +
          jcsCanonicalize(projectUnifiedPolicyCapabilities(input)),
      ),
    ),
  );
}

export function unifiedPolicyCapabilityFromNative(
  input: unknown,
): UnifiedPolicyCapability {
  const value = object(input, "native capability");
  exactKeys(
    value,
    ["service", "space", "path", "actions", "caveat"],
    "native capability",
  );
  const service = nonEmptyString(value.service, "native.service");
  const actions = value.actions;
  if (!Array.isArray(actions)) throw new Error("native.actions is invalid");
  if (
    service === "tinycloud.encryption" &&
    value.caveat === undefined &&
    value.space === value.path &&
    actions.length === 1 &&
    actions[0] === "tinycloud.encryption/decrypt"
  ) {
    return normalizeUnifiedPolicyCapability({
      kind: "encryption",
      resource: value.space,
      action: actions[0],
    });
  }
  if (
    service !== "tinycloud.kv" ||
    typeof value.space !== "string" ||
    typeof value.path !== "string"
  )
    throw new Error("native capability is not supported");
  const caveat = object(value.caveat, "native.caveat");
  exactKeys(caveat, ["type", "kind", "value"], "native selector caveat");
  const writerPrefix = caveat.type === WRITER_PREFIX_CAVEAT_TYPE && caveat.kind === WRITER_PREFIX_SELECTOR;
  if (
    (!writerPrefix && caveat.type !== "xyz.tinycloud.resource/selector") ||
    (!writerPrefix && caveat.kind !== "exact" && caveat.kind !== "prefix") ||
    caveat.value !== `${value.space.startsWith("tinycloud:") ? value.space : `tinycloud://${value.space}`}/kv/${value.path}`
  )
    throw new Error("native selector caveat does not match capability");
  return normalizeUnifiedPolicyCapability({
    kind: "kv",
    resource: caveat.value,
    selector: caveat.kind,
    actions,
  });
}

export function contentSourceDigestHex(input: UnifiedContentSource): string {
  return hex(
    sha256(
      new TextEncoder().encode(
        CONTENT_SOURCE_V1_DOMAIN + jcsCanonicalize(input),
      ),
    ),
  );
}

function exactObject(
  value: unknown,
  keys: readonly string[],
  label: string,
): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} is invalid`);
  }
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== keys.length ||
    keys.some((key) => !Object.prototype.hasOwnProperty.call(record, key))
  ) {
    throw new Error(`${label} is invalid`);
  }
  return record;
}

function didKeyEd25519PublicKey(value: string): Uint8Array {
  const principal = value.split("#", 1)[0]!;
  if (!principal.startsWith("did:key:")) {
    throw new Error("policy enforcer binding signer is invalid");
  }
  const material = base58btc.decode(principal.slice("did:key:".length));
  if (material.length !== 34 || material[0] !== 0xed || material[1] !== 0x01) {
    throw new Error("policy enforcer binding signer is invalid");
  }
  return material.slice(2);
}

/**
 * Register a signed policy and its sibling roots with the embedded Node
 * Policy/v3 runtime. This is intentionally application-neutral: callers
 * supply policy material, while Node owns both transport endpoints.
 * Sends to the nodeOrigin you pass and does not consult the registry.
 * Use Node/Web registerPolicy for registry routing.
 */
export async function registerPolicyV3(
  input: RegisterPolicyV3Input,
): Promise<RegisterPolicyV3Receipt> {
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const rootExpiresAt = new Date(input.rootExpiresAt);
  const canonicalRootExpiresAt = new Date(
    Math.floor(rootExpiresAt.getTime() / 1000) * 1000,
  )
    .toISOString()
    .replace(/\.000Z$/, "Z");
  if (
    !Number.isFinite(rootExpiresAt.getTime()) ||
    canonicalRootExpiresAt !== input.rootExpiresAt ||
    rootExpiresAt.getTime() <= Date.now()
  ) {
    throw new Error("policy root expiry is invalid");
  }
  const bindingResponse = await fetchFn(
    new URL("/policy/v3/enforcer-bindings", input.nodeOrigin).toString(),
    {
      method: "POST",
      redirect: "error",
      signal: input.signal,
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        rootExpiresAt: input.rootExpiresAt,
        enforcerDid: input.enforcerDid,
      }),
    },
  );
  if (!bindingResponse.ok) {
    throw await httpResponseError(bindingResponse, "policy enforcer binding rejected");
  }
  const binding = exactObject(
    await bindingResponse.json(),
    [
      "schema",
      "enforcerDid",
      "nodeAudience",
      "attestationBindingDigestHex",
      "issuedAt",
      "expiresAt",
      "signature",
    ],
    "policy enforcer binding",
  );
  const signature = exactObject(
    binding.signature,
    ["suite", "signerDid", "value"],
    "policy enforcer binding signature",
  );
  const expectedBindingDigestHex = hex(
    sha256(
      new TextEncoder().encode(
        jcsCanonicalize({
          enforcerDid: input.enforcerDid,
          nodeAudience: input.expectedNodeAudience,
        }),
      ),
    ),
  );
  if (
    binding.schema !== ATTESTED_ENFORCER_BINDING_V2_SCHEMA ||
    binding.enforcerDid !== input.enforcerDid ||
    binding.nodeAudience !== input.expectedNodeAudience ||
    binding.attestationBindingDigestHex !== expectedBindingDigestHex ||
    binding.expiresAt !== input.rootExpiresAt ||
    typeof binding.issuedAt !== "string" ||
    Date.parse(binding.issuedAt) > Date.now() ||
    signature.suite !== "Ed25519" ||
    signature.signerDid !== input.expectedNodeAudience ||
    typeof signature.value !== "string"
  ) {
    throw new Error("policy enforcer binding is invalid");
  }
  const { signature: _signature, ...unsignedBinding } = binding;
  const signedBinding = sha256(
    new TextEncoder().encode(
      `xyz.tinycloud.policy/AttestedEnforcerBinding/v2\0${jcsCanonicalize(unsignedBinding)}`,
    ),
  );
  if (
    !ed25519.verify(
      decodeBase64Url(signature.value),
      signedBinding,
      didKeyEd25519PublicKey(input.expectedNodeAudience),
      { zip215: false },
    )
  ) {
    throw new Error("policy enforcer binding signature is invalid");
  }

  const response = await fetchFn(
    new URL("/policy/v3/policies", input.nodeOrigin).toString(),
    {
      method: "POST",
      redirect: "error",
      signal: input.signal,
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        policyCid: input.policyCid,
        policy: input.policy,
        policyRoot: input.policyRoot.authorization.replace(/^Bearer\s+/i, ""),
        enforcementRoot: input.enforcementRoot.authorization.replace(/^Bearer\s+/i, ""),
        contentSourceDigestHex: input.contentSourceDigestHex,
        nativeProjectionHashHex: input.nativeProjectionHashHex,
        attestedEnforcerBinding: binding,
      }),
    },
  );
  if (!response.ok) {
    throw await httpResponseError(response, "policy registration rejected");
  }
  const receipt = exactObject(
    await response.json(),
    ["policyCid", "policyRootCid", "enforcementRootCid"],
    "policy registration response",
  );
  if (
    receipt.policyCid !== input.policyCid ||
    receipt.policyRootCid !== input.policyRoot.cid ||
    receipt.enforcementRootCid !== input.enforcementRoot.cid
  ) {
    throw new Error("policy registration response binding is invalid");
  }
  return {
    policyCid: input.policyCid,
    policyRootCid: input.policyRoot.cid,
    enforcementRootCid: input.enforcementRoot.cid,
    attestedEnforcerBinding: binding as unknown as AttestedEnforcerBindingV2,
  };
}

export function policyDigestHex(
  policy: Omit<UnifiedPolicyV1, "policyId" | "signature">,
): string {
  const canonicalPolicy = {
    ...policy,
    capabilityCeiling: policy.capabilityCeiling.map(
      normalizeUnifiedPolicyCapability,
    ),
  };
  return hex(
    sha256(
      new TextEncoder().encode(
        POLICY_V1_DOMAIN + jcsCanonicalize(canonicalPolicy),
      ),
    ),
  );
}

export function policyIdForDigestHex(digestHex: string): string {
  const digest = Uint8Array.from(
    (digestHex.match(/.{2}/g) ?? []).map((byte) => Number.parseInt(byte, 16)),
  );
  if (digest.length !== 32) throw new Error("policy digest must be 32 bytes");
  return `pol_${base32Lower(digest)}`;
}

export function policyCidFromCanonicalBytes(bytes: Uint8Array): string {
  return CID.createV1(0x55, createDigest(0x12, sha256(bytes))).toString();
}

const CompactHeaderSchema = z.object({
  alg: z.literal("EdDSA"),
  jwk: z.object({ alg: z.literal("EdDSA"), crv: z.literal("Ed25519"), kty: z.literal("OKP"), x: z.string().min(1) }).strict(),
  typ: z.literal("JWT"),
  ucv: z.literal("0.10.0"),
}).strict();
const CompactPayloadSchema = z.object({
  att: z.record(z.record(z.array(z.unknown()).min(1))),
  aud: z.string().min(1),
  exp: z.number().int(),
  fct: z.array(z.record(z.unknown())).length(1),
  iss: z.string().min(1),
  nbf: z.number().int(),
  nnc: z.string().min(1),
  prf: z.array(z.string().min(1)),
}).strict();

export interface CompactUcanAuthorizationV1 {
  readonly authorization: string;
  readonly cid: string;
  readonly header: z.infer<typeof CompactHeaderSchema>;
  readonly payload: z.infer<typeof CompactPayloadSchema>;
}

export interface SignCompactUcanAuthorizationInput {
  readonly issuerDid: string;
  readonly audienceDid: string;
  readonly attenuation: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
  readonly facts: readonly [Readonly<Record<string, unknown>>];
  readonly proofs: readonly string[];
  readonly notBefore: number;
  readonly expiresAt: number;
  readonly nonce: string;
  readonly sign: (bytes: Uint8Array) => Promise<Uint8Array>;
}

export interface SignCompactUcanRootAuthorizationInput {
  readonly issuerDid: string;
  readonly audienceDid: string;
  readonly attenuation: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
  readonly facts: readonly [Readonly<Record<string, unknown>>];
  readonly notBefore: number;
  readonly expiresAt: number;
  readonly nonce: string;
  readonly sign: (bytes: Uint8Array) => Promise<Uint8Array>;
}

async function signCompactUcan(
  input: SignCompactUcanAuthorizationInput,
): Promise<CompactUcanAuthorizationV1> {
  const principal = input.issuerDid.split("#", 1)[0]!;
  const didMaterial = principal.startsWith("did:key:")
    ? base58btc.decode(principal.slice("did:key:".length))
    : new Uint8Array();
  if (didMaterial.length !== 34 || didMaterial[0] !== 0xed || didMaterial[1] !== 0x01)
    throw new Error("compact UCAN signer must be did:key Ed25519");
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: encodeBase64Url(didMaterial.slice(2)) }, typ: "JWT", ucv: "0.10.0" };
  const payload = {
    att: input.attenuation,
    aud: input.audienceDid,
    exp: input.expiresAt,
    fct: input.facts,
    iss: input.issuerDid.includes("#") ? input.issuerDid : `${principal}#${principal.slice("did:key:".length)}`,
    nbf: input.notBefore,
    nnc: input.nonce,
    prf: input.proofs,
  };
  const protectedSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(header)));
  const payloadSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(payload)));
  const signature = await input.sign(new TextEncoder().encode(`${protectedSegment}.${payloadSegment}`));
  if (signature.length !== 64) throw new Error("compact Authorization signature must be Ed25519");
  return parseCompactUcanAuthorization(`${protectedSegment}.${payloadSegment}.${encodeBase64Url(signature)}`);
}

/** Sign exact compact-UCAN bytes with a caller-owned, potentially non-extractable key. */
export async function signCompactUcanAuthorization(
  input: SignCompactUcanAuthorizationInput,
): Promise<CompactUcanAuthorizationV1> {
  if (input.notBefore >= input.expiresAt || input.expiresAt - input.notBefore > 60)
    throw new Error("compact invocation lifetime must be between one and 60 seconds");
  return signCompactUcan(input);
}

/** Sign a proofless policy root without weakening the 60-second invocation profile. */
export async function signCompactUcanRootAuthorization(
  input: SignCompactUcanRootAuthorizationInput,
): Promise<CompactUcanAuthorizationV1> {
  if (input.notBefore >= input.expiresAt || input.expiresAt - input.notBefore > MAX_POLICY_ROOT_SECONDS)
    throw new Error("compact policy root lifetime must be between one second and 31 days");
  return signCompactUcan({ ...input, proofs: [] });
}

export interface CompactPolicyInvocationInput {
  readonly sessionAuthorization: string;
  readonly sessionCid: string;
  readonly recipientDid: string;
  readonly audienceDid: string;
  readonly resource: string;
  readonly action: string;
  readonly caveat?: Readonly<Record<string, unknown>>;
  readonly facts?: Readonly<Record<string, unknown>>;
  readonly privateKey: Uint8Array;
  readonly now?: number;
  readonly nonce?: string;
}

/** Sign a fresh one-parent ordinary invocation; S0 itself is never a bearer. */
export function createCompactPolicyInvocation(
  input: CompactPolicyInvocationInput,
): CompactUcanAuthorizationV1 {
  const session = parsePolicySessionUcan(input.sessionAuthorization);
  if (session.cid !== input.sessionCid || session.aud !== input.recipientDid)
    throw new Error("policy session does not bind the recipient signer");
  const principal = input.recipientDid.split("#", 1)[0]!;
  const didMaterial = base58btc.decode(principal.slice("did:key:".length));
  if (didMaterial.length !== 34 || didMaterial[0] !== 0xed || didMaterial[1] !== 0x01)
    throw new Error("policy invocation signer must be did:key Ed25519");
  const publicKey = ed25519.getPublicKey(input.privateKey);
  if (!equalBytes(publicKey, didMaterial.slice(2)))
    throw new Error("policy invocation private key does not bind recipient DID");
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const exp = Math.min(now + 60, session.exp);
  if (exp <= now) throw new Error("policy session has expired");
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: encodeBase64Url(publicKey) }, typ: "JWT", ucv: "0.10.0" };
  const payload = {
    att: { [input.resource]: { [input.action]: [input.caveat ?? {}] } },
    aud: input.audienceDid,
    exp,
    fct: [input.facts ?? { type: "tinycloud.policy.invocation/v1", policyCid: session.fact.policyCid, sessionCid: session.cid }],
    iss: input.recipientDid.includes("#") ? input.recipientDid : `${principal}#${principal.slice("did:key:".length)}`,
    nbf: now,
    nnc: input.nonce ?? encodeBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    prf: [session.cid],
  };
  const protectedSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(header)));
  const payloadSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(payload)));
  const signingInput = new TextEncoder().encode(`${protectedSegment}.${payloadSegment}`);
  const signature = ed25519.sign(signingInput, input.privateKey);
  return parseCompactUcanAuthorization(`${protectedSegment}.${payloadSegment}.${encodeBase64Url(signature)}`);
}

export interface CompactPolicyDescendantInput {
  readonly parentAuthorization: string;
  readonly parentCid: string;
  readonly issuerDid: string;
  readonly audienceDid: string;
  readonly attenuation: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
  /** Start of the window; defaults to one second after the parent's start. */
  readonly now?: number;
  /** Defaults to the longest window the parent allows: one second inside it. */
  readonly expiresAt?: number;
  readonly nonce?: string;
}

/** The checked claims of a descendant, before anyone signs them. */
function compactPolicyDescendantClaims(input: CompactPolicyDescendantInput) {
  const parent = parseCompactUcanAuthorization(input.parentAuthorization, input.parentCid);
  if (parent.payload.aud !== input.issuerDid) throw new Error("policy descendant issuer is not the parent audience");
  const parentFact = parent.payload.fct[0]!;
  const depth = parentFact.remainingRedelegationDepth;
  if (!Number.isInteger(depth) || (depth as number) <= 0) throw new Error("policy descendant depth is exhausted");
  if (!compactAttenuationContains(parent.payload.att, input.attenuation))
    throw new Error("policy descendant exceeds the parent attenuation");
  // Start just inside the parent's window, so a fresh link is usable at once.
  const now = Math.max(input.now ?? parent.payload.nbf + 1, parent.payload.nbf + 1);
  const exp = Math.min(input.expiresAt ?? parent.payload.exp - 1, parent.payload.exp - 1);
  if (exp <= now) throw new Error("policy parent has no strictly narrower validity window");
  return {
    parentCid: parent.cid,
    fact: { ...parentFact, remainingRedelegationDepth: (depth as number) - 1 },
    notBefore: now,
    expiresAt: exp,
    nonce: input.nonce ?? encodeBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

export function createCompactPolicyDescendant(
  input: CompactPolicyDescendantInput & { readonly privateKey: Uint8Array },
): CompactUcanAuthorizationV1 {
  const claims = compactPolicyDescendantClaims(input);
  const principal = input.issuerDid.split("#", 1)[0]!;
  const didMaterial = base58btc.decode(principal.slice("did:key:".length));
  const publicKey = ed25519.getPublicKey(input.privateKey);
  if (didMaterial.length !== 34 || !equalBytes(publicKey, didMaterial.slice(2))) throw new Error("policy descendant signer does not bind issuer DID");
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: encodeBase64Url(publicKey) }, typ: "JWT", ucv: "0.10.0" };
  const payload = {
    att: input.attenuation,
    aud: input.audienceDid,
    exp: claims.expiresAt,
    fct: [claims.fact],
    iss: input.issuerDid.includes("#") ? input.issuerDid : `${principal}#${principal.slice("did:key:".length)}`,
    nbf: claims.notBefore,
    nnc: claims.nonce,
    prf: [claims.parentCid],
  };
  const protectedSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(header)));
  const payloadSegment = encodeBase64Url(new TextEncoder().encode(jcsCanonicalize(payload)));
  const signature = ed25519.sign(new TextEncoder().encode(`${protectedSegment}.${payloadSegment}`), input.privateKey);
  return parseCompactUcanAuthorization(`${protectedSegment}.${payloadSegment}.${encodeBase64Url(signature)}`);
}

/**
 * The same descendant, signed by a caller-owned key that may be
 * non-extractable. The result is verified against the issuer DID.
 */
export async function signCompactPolicyDescendant(
  input: CompactPolicyDescendantInput & { readonly sign: (bytes: Uint8Array) => Promise<Uint8Array> },
): Promise<CompactUcanAuthorizationV1> {
  const claims = compactPolicyDescendantClaims(input);
  return signCompactUcan({
    issuerDid: input.issuerDid,
    audienceDid: input.audienceDid,
    attenuation: input.attenuation,
    facts: [claims.fact],
    proofs: [claims.parentCid],
    notBefore: claims.notBefore,
    expiresAt: claims.expiresAt,
    nonce: claims.nonce,
    sign: input.sign,
  });
}

/** Byte-independent semantic containment shared by S0, descendants and mint requests. */
export function compactAttenuationContains(
  parent: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>,
  child: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>,
): boolean {
  const selector = (value: readonly unknown[]): { readonly kind: "exact" | "prefix"; readonly value: string } | undefined => {
    if (value.length !== 1 || !isRecordValue(value[0])) return undefined;
    const caveat = value[0];
    if (Object.keys(caveat).length !== 3 || caveat.type !== "xyz.tinycloud.resource/selector" || (caveat.kind !== "exact" && caveat.kind !== "prefix") || typeof caveat.value !== "string") return undefined;
    return { kind: caveat.kind, value: caveat.value };
  };
  const equal = (left: unknown, right: unknown): boolean => jcsCanonicalize(left) === jcsCanonicalize(right);
  return Object.entries(child).every(([childResource, childActions]) =>
    Object.entries(childActions).every(([action, childCaveats]) =>
      Object.entries(parent).some(([parentResource, parentActions]) => {
        const parentCaveats = parentActions[action];
        if (parentCaveats === undefined) return false;
        if (parentResource === childResource && equal(parentCaveats, childCaveats)) return true;
        const parentSelector = selector(parentCaveats);
        const childSelector = selector(childCaveats);
        return parentSelector?.kind === "prefix"
          && childSelector !== undefined
          && parentSelector.value === parentResource
          && childSelector.value === childResource
          && (childResource === parentResource || childResource.startsWith(`${parentResource}/`));
      }),
    ),
  );
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseCompactUcanAuthorization(
  input: string,
  expectedCid?: string,
): CompactUcanAuthorizationV1 {
  if (typeof input !== "string" || /\s/.test(input))
    throw new Error("Authorization must be compact UCAN bytes");
  const segments = input.split(".");
  if (segments.length !== 3 || segments.some((segment) => segment.length === 0))
    throw new Error("Authorization must have three compact segments");
  const [headerSegment, payloadSegment, signatureSegment] = segments as [string, string, string];
  const headerBytes = decodeBase64Url(headerSegment);
  const payloadBytes = decodeBase64Url(payloadSegment);
  const signature = decodeBase64Url(signatureSegment);
  const headerValue: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(headerBytes));
  const payloadValue: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes));
  if (jcsCanonicalize(headerValue) !== new TextDecoder().decode(headerBytes)
    || jcsCanonicalize(payloadValue) !== new TextDecoder().decode(payloadBytes))
    throw new Error("compact UCAN segments are not canonical JCS");
  const header = CompactHeaderSchema.parse(headerValue);
  const payload = CompactPayloadSchema.parse(payloadValue);
  if (payload.nbf >= payload.exp) throw new Error("compact UCAN validity is empty");
  const principal = payload.iss.split("#", 1)[0]!;
  const didMaterial = principal.startsWith("did:key:")
    ? base58btc.decode(principal.slice("did:key:".length))
    : new Uint8Array();
  if (didMaterial.length !== 34 || didMaterial[0] !== 0xed || didMaterial[1] !== 0x01)
    throw new Error("compact UCAN issuer must be did:key Ed25519");
  const publicKey = didMaterial.slice(2);
  if (!equalBytes(publicKey, decodeBase64Url(header.jwk.x)))
    throw new Error("compact UCAN JWK does not bind issuer");
  if (!ed25519.verify(signature, new TextEncoder().encode(`${headerSegment}.${payloadSegment}`), publicKey))
    throw new Error("compact UCAN signature is invalid");
  const cid = CID.createV1(0x55, createDigest(0x1e, blake3(new TextEncoder().encode(input)))).toString();
  if (expectedCid !== undefined && cid !== expectedCid)
    throw new Error("compact UCAN CID does not match exact Authorization bytes");
  return { authorization: input, cid, header, payload };
}

const SignedCompactAttenuationSchema = z.record(z.record(z.array(z.unknown()).min(1)));
/** Verify an issued UCAN's exact bytes while reading its signed attenuation and issuer. */
export function parseSignedCompactUcanAttenuation(input: string, expectedCid?: string): {
  cid: string;
  payload: { att: z.infer<typeof SignedCompactAttenuationSchema>; aud: string; iss: string };
} {
  if (typeof input !== "string" || /\s/.test(input))
    throw new Error("Authorization must be compact UCAN bytes");
  const segments = input.split(".");
  if (segments.length !== 3 || segments.some((segment) => segment.length === 0))
    throw new Error("Authorization must have three compact segments");
  const [headerSegment, payloadSegment, signatureSegment] = segments as [string, string, string];
  const headerValue: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64Url(headerSegment)));
  const payloadValue: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64Url(payloadSegment)));
  if (!isRecordValue(headerValue) || !isRecordValue(headerValue.jwk) ||
    headerValue.alg !== "EdDSA" || headerValue.typ !== "JWT" || headerValue.ucv !== "0.10.0" ||
    headerValue.jwk.kty !== "OKP" || headerValue.jwk.crv !== "Ed25519" ||
    !isRecordValue(payloadValue) || typeof payloadValue.iss !== "string")
    throw new Error("Authorization has an invalid signed UCAN header or issuer");
  const att = SignedCompactAttenuationSchema.parse(payloadValue.att);
  const principal = payloadValue.iss.split("#", 1)[0]!;
  const didMaterial = principal.startsWith("did:key:")
    ? base58btc.decode(principal.slice("did:key:".length))
    : new Uint8Array();
  const publicKey = didMaterial.length === 34 && didMaterial[0] === 0xed && didMaterial[1] === 0x01
    ? didMaterial.slice(2)
    : new Uint8Array();
  const jwkKey = typeof headerValue.jwk.x === "string" ? decodeBase64Url(headerValue.jwk.x) : new Uint8Array();
  if (publicKey.length !== 32 || !equalBytes(publicKey, jwkKey))
    throw new Error("compact UCAN JWK does not bind issuer");
  const signature = decodeBase64Url(signatureSegment);
  if (!ed25519.verify(signature, new TextEncoder().encode(`${headerSegment}.${payloadSegment}`), publicKey))
    throw new Error("compact UCAN signature is invalid");
  if (typeof payloadValue.aud !== "string" || payloadValue.aud.length === 0)
    throw new Error("compact UCAN signed audience is missing");
  const cid = CID.createV1(0x55, createDigest(0x1e, blake3(new TextEncoder().encode(input)))).toString();
  if (expectedCid !== undefined && cid !== expectedCid) throw new Error("compact UCAN CID does not match exact Authorization bytes");
  return { cid, payload: { att, aud: payloadValue.aud, iss: payloadValue.iss } };
}

export function parsePolicySessionUcan(
  authorization: string,
  expectedProofs?: readonly [string, string],
): PolicySessionUcanV1 {
  const parsed = parseCompactUcanAuthorization(authorization);
  const fact = parsed.payload.fct[0]!;
  if (parsed.payload.prf.length !== 2 || parsed.payload.prf[0] === parsed.payload.prf[1])
    throw new Error("policy session UCAN requires two distinct ordered proofs");
  if (expectedProofs !== undefined
    && (parsed.payload.prf[0] !== expectedProofs[0] || parsed.payload.prf[1] !== expectedProofs[1]))
    throw new Error("policy session UCAN ordered proofs do not match");
  const factKeys = Object.keys(fact);
  const hasLegacyFactShape = factKeys.length === POLICY_SESSION_FACT_KEYS.length
    && factKeys.every((key) => POLICY_SESSION_FACT_KEYS.includes(key as never))
    && POLICY_SESSION_FACT_KEYS.every((key) => key in fact);
  const hasV4AuditFactShape = factKeys.length === POLICY_SESSION_FACT_KEYS.length + POLICY_SESSION_V4_AUDIT_FACT_KEYS.length
    && factKeys.every((key) => POLICY_SESSION_FACT_KEYS.includes(key as never) || POLICY_SESSION_V4_AUDIT_FACT_KEYS.includes(key as never))
    && POLICY_SESSION_FACT_KEYS.every((key) => key in fact)
    && POLICY_SESSION_V4_AUDIT_FACT_KEYS.every((key) => key in fact);
  if (!hasLegacyFactShape && !hasV4AuditFactShape)
    throw new Error("policy session UCAN fact is incomplete");
  if (hasV4AuditFactShape
    && (!LOWER_SHA256_HEX.test(fact.credentialIdAuditDigestHex as string)
      || !LOWER_SHA256_HEX.test(fact.presentationJtiAuditDigestHex as string)))
    throw new Error("policy session UCAN v4 audit facts are invalid");
  if (
    fact.profile !== POLICY_SESSION_UCAN_V1_PROFILE ||
    typeof fact.remainingRedelegationDepth !== "number" ||
    !Number.isInteger(fact.remainingRedelegationDepth) ||
    fact.remainingRedelegationDepth < 0 ||
    fact.remainingRedelegationDepth > 8 ||
    parsed.payload.exp - parsed.payload.nbf > MAX_POLICY_ROOT_SECONDS ||
    parsed.payload.iss.split("#", 1)[0] !== fact.nodeAudience ||
    parsed.payload.aud !== fact.recipientDid
  )
    throw new Error("policy session UCAN fact is invalid");
  return {
    authorization,
    cid: parsed.cid,
    iss: parsed.payload.iss,
    aud: parsed.payload.aud,
    prf: parsed.payload.prf as [string, string],
    att: parsed.payload.att,
    nbf: parsed.payload.nbf,
    exp: parsed.payload.exp,
    nnc: parsed.payload.nnc,
    fact,
  };
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1)
    throw new Error("value is not canonical base64url");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = typeof atob === "function"
    ? atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))
    : Buffer.from(normalized, "base64").toString("binary");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const encoded = typeof btoa === "function"
    ? btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")
    : Buffer.from(bytes).toString("base64url");
  if (encoded !== value) throw new Error("value is not canonical base64url");
  return bytes;
}

function encodeBase64Url(value: Uint8Array): string {
  return typeof btoa === "function"
    ? btoa(String.fromCharCode(...value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")
    : Buffer.from(value).toString("base64url");
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base32Lower(bytes: Uint8Array): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31];
  return output;
}
