import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { base58btc } from "multiformats/bases/base58";
import {
  admittedRowForProfile,
  credentialRequirementDigest,
  isOrgMembershipRequirement,
  ORG_ISSUER_DID_PATTERN,
  ORG_MEMBERSHIP_CREDENTIAL_TYPE_ID,
  ORG_MEMBERSHIP_FREE_PROFILE_ID,
  ORG_MEMBERSHIP_PROFILE_ID,
  sameAccountPrincipal,
  validateCredentialRequirement,
} from "../credentials/requirement";
import {
  encodeBase64Url,
  isDigest,
  sha256Base64Url,
} from "../credentials/digest";
import type {
  CredentialRequirement,
  IssuedCredentialEnvelope,
  VerifiedCredential,
} from "../credentials/types";
import { jcsCanonicalize } from "./jcs";
import { httpResponseError } from "../http-error";
import {
  compactAttenuationForPolicyCapabilities,
  normalizeUnifiedPolicyCapability,
  parsePolicySessionUcan,
  policyCidFromCanonicalBytes,
  policyIdForDigestHex,
  requestPolicyChallengeV3,
  unifiedPolicyCapabilityContains,
  type PolicyChallengeV3,
  type PolicySessionUcanV1,
  type UnifiedContentSource,
  type UnifiedPolicyCapability,
} from "./unified";

export const POLICY_V2_SCHEMA = "xyz.tinycloud.policy/policy/v2" as const;
export const POLICY_V2_DOMAIN = "xyz.tinycloud.policy/policy/v2\0";
export const POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE =
  "TinyCloudPolicyCredentialRequirement" as const;
export const POLICY_PRESENTATION_V3_SCHEMA =
  "xyz.tinycloud.policy/presentation/v3" as const;
export const POLICY_PRESENTATION_V3_DOMAIN =
  "xyz.tinycloud.policy/Presentation/v3\0";
export const POLICY_PRESENTATION_V4_SCHEMA =
  "xyz.tinycloud.policy/presentation/v4" as const;
export const POLICY_PRESENTATION_V4_DOMAIN =
  "xyz.tinycloud.policy/Presentation/v4\0";

export interface PolicyCredentialRequirementV1 {
  readonly type: typeof POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE;
  readonly version: 1;
  readonly requirementDigest: string;
  readonly descriptorDigest: string;
  readonly issuerDid: string;
  /** Pins one issuer key. Omitted: any key of `issuerDid` the node trusts is accepted. */
  readonly issuerKid?: string;
  readonly profile: { readonly id: string; readonly version: 1 };
  readonly credentialType: { readonly id: string; readonly version: 1 };
}

export interface UnifiedPolicyV2 {
  readonly schema: typeof POLICY_V2_SCHEMA;
  readonly policyId: string;
  readonly ownerDid: string;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly contentSource: UnifiedContentSource;
  readonly capabilityCeiling: readonly UnifiedPolicyCapability[];
  readonly credentialRequirement: PolicyCredentialRequirementV1;
  readonly signature: {
    readonly suite: "Ed25519";
    readonly signerDid: string;
    readonly value: string;
  };
}

export type UnsignedUnifiedPolicyV2 = Omit<
  UnifiedPolicyV2,
  "policyId" | "signature"
>;

export interface PolicyCredentialPresentationV3 {
  readonly schema: typeof POLICY_PRESENTATION_V3_SCHEMA;
  readonly jti: string;
  readonly challengeId: string;
  readonly nonce: string;
  readonly policyCid: string;
  readonly nodeAudience: string;
  readonly holderDid: string;
  readonly subjectDid: string;
  readonly credentialSpaceOwnerDid: string;
  readonly credentialDigest: string;
  readonly requirementDigest: string;
  readonly descriptorDigest: string;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly signature: {
    readonly suite: "Ed25519";
    readonly signerDid: string;
    readonly value: string;
  };
}

export interface UnsignedPolicyCredentialPresentationV4 {
  readonly schema: typeof POLICY_PRESENTATION_V4_SCHEMA;
  readonly jti: string;
  readonly challengeId: string;
  readonly nonce: string;
  readonly policyCid: string;
  readonly nodeAudience: string;
  readonly holderDid: string;
  readonly subjectDid: string;
  readonly credentialDigest: string;
  readonly requirementDigest: string;
  readonly descriptorDigest: string;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface PolicyCredentialPresentationV4
  extends UnsignedPolicyCredentialPresentationV4 {
  readonly signature: {
    readonly suite: "Ed25519";
    readonly signerDid: string;
    readonly value: string;
  };
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): void {
  const expected = [...keys].sort();
  const actual = Object.keys(value).sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new Error(`${label} contains an unknown or missing field`);
  }
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

/** Loopback hosts a local Node may serve plain HTTP on when explicitly opted in. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function policyNodeOrigin(
  value: string,
  options?: { readonly allowInsecureLocalhost?: boolean },
): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("policy node origin is invalid");
  }
  if (
    (url.protocol !== "https:" &&
      !(
        options?.allowInsecureLocalhost === true &&
        url.protocol === "http:" &&
        LOOPBACK_HOSTS.has(url.hostname)
      )) ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error("policy node origin is invalid");
  }
  return url.origin;
}

function versionPair(
  value: unknown,
  label: string,
): { readonly id: string; readonly version: 1 } {
  const item = record(value, label);
  exactKeys(item, ["id", "version"], label);
  if (item.version !== 1) throw new Error(`${label} version is unsupported`);
  return Object.freeze({ id: nonEmpty(item.id, `${label}.id`), version: 1 });
}

export function validatePolicyCredentialRequirementV1(
  value: unknown,
): PolicyCredentialRequirementV1 {
  const item = record(value, "policy credential requirement");
  exactKeys(
    item,
    [
      "type",
      "version",
      "requirementDigest",
      "descriptorDigest",
      "issuerDid",
      ...("issuerKid" in item ? ["issuerKid"] : []),
      "profile",
      "credentialType",
    ],
    "policy credential requirement",
  );
  if (
    item.type !== POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE ||
    item.version !== 1 ||
    !isDigest(item.requirementDigest) ||
    !isDigest(item.descriptorDigest)
  ) {
    throw new Error("policy credential requirement is invalid");
  }
  const issuerDid = nonEmpty(item.issuerDid, "policy credential issuer");
  const profile = versionPair(item.profile, "policy credential profile");
  const credentialType = versionPair(item.credentialType, "policy credential type");
  // The org-membership family: the policy names the paid row, an org issuer
  // and the org credential type. The free row is admitted only through the
  // requirement's admittedRows.
  const orgFamily = profile.id === ORG_MEMBERSHIP_PROFILE_ID;
  if (
    profile.id === ORG_MEMBERSHIP_FREE_PROFILE_ID ||
    orgFamily !== ORG_ISSUER_DID_PATTERN.test(issuerDid) ||
    (orgFamily && credentialType.id !== ORG_MEMBERSHIP_CREDENTIAL_TYPE_ID)
  ) {
    throw new Error("policy credential requirement is invalid");
  }
  return Object.freeze({
    type: POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE,
    version: 1,
    requirementDigest: item.requirementDigest,
    descriptorDigest: item.descriptorDigest,
    issuerDid,
    ...(item.issuerKid === undefined
      ? {}
      : { issuerKid: nonEmpty(item.issuerKid, "policy credential issuer key") }),
    profile,
    credentialType,
  });
}

/**
 * The descriptor digest a credential must carry: the projection's for a
 * single-row requirement, or the admitted row selected by the credential's
 * signed profile for the org-membership family. Undefined when the credential
 * does not match the commitment.
 */
function committedDescriptorDigest(
  requirement: CredentialRequirement,
  commitment: PolicyCredentialRequirementV1,
  credential: Pick<VerifiedCredential, "profile" | "credentialType" | "issuerDid" | "issuerKid">,
): string | undefined {
  if (
    credential.issuerDid !== commitment.issuerDid ||
    (commitment.issuerKid !== undefined && credential.issuerKid !== commitment.issuerKid) ||
    jcsCanonicalize(credential.credentialType) !== jcsCanonicalize(commitment.credentialType) ||
    jcsCanonicalize(requirement.profile) !== jcsCanonicalize(commitment.profile) ||
    jcsCanonicalize(requirement.credentialType) !== jcsCanonicalize(commitment.credentialType)
  ) return undefined;
  if (requirement.admittedRows !== undefined) {
    const row = admittedRowForProfile(requirement, credential.profile);
    if (row === undefined || requirement.admittedRows[0]?.descriptorDigest !== commitment.descriptorDigest) return undefined;
    return row.descriptorDigest;
  }
  return jcsCanonicalize(credential.profile) === jcsCanonicalize(commitment.profile)
    ? commitment.descriptorDigest
    : undefined;
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function policyV2DigestHex(input: UnsignedUnifiedPolicyV2): string {
  const canonicalPolicy = {
    ...input,
    credentialRequirement: validatePolicyCredentialRequirementV1(
      input.credentialRequirement,
    ),
    capabilityCeiling: input.capabilityCeiling.map(
      normalizeUnifiedPolicyCapability,
    ),
  };
  return hex(
    sha256(
      new TextEncoder().encode(
        POLICY_V2_DOMAIN + jcsCanonicalize(canonicalPolicy),
      ),
    ),
  );
}

function date(value: unknown, label: string): string {
  const text = nonEmpty(value, label);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${label} is invalid`);
  return text;
}

function rfc3339Seconds(value: Date): string {
  return new Date(Math.floor(value.getTime() / 1000) * 1000)
    .toISOString()
    .replace(/\.000Z$/, "Z");
}

/**
 * Validate the exact non-PII Policy/v2 commitment consumed by the holder.
 * The caller supplies policy bytes already owner-signature verified by Share;
 * Node remains the authoritative signature verifier at admission.
 */
export function validateUnifiedPolicyV2(
  value: unknown,
  expectedPolicyCid?: string,
): UnifiedPolicyV2 {
  const item = record(value, "Policy/v2");
  const allowed = [
    "schema",
    "policyId",
    "ownerDid",
    "createdAt",
    "contentSource",
    "capabilityCeiling",
    "credentialRequirement",
    "signature",
    ...(item.expiresAt === undefined ? [] : ["expiresAt"]),
  ];
  exactKeys(item, allowed, "Policy/v2");
  if (item.schema !== POLICY_V2_SCHEMA || !Array.isArray(item.capabilityCeiling)) {
    throw new Error("Policy/v2 is invalid");
  }
  const ownerDid = nonEmpty(item.ownerDid, "Policy/v2 ownerDid");
  const signature = record(item.signature, "Policy/v2 signature");
  exactKeys(signature, ["suite", "signerDid", "value"], "Policy/v2 signature");
  if (
    signature.suite !== "Ed25519" ||
    signature.signerDid !== ownerDid ||
    typeof signature.value !== "string" ||
    signature.value.length === 0
  ) {
    throw new Error("Policy/v2 signature binding is invalid");
  }
  const policy = Object.freeze({
    schema: POLICY_V2_SCHEMA,
    policyId: nonEmpty(item.policyId, "Policy/v2 policyId"),
    ownerDid,
    createdAt: date(item.createdAt, "Policy/v2 createdAt"),
    ...(item.expiresAt === undefined
      ? {}
      : { expiresAt: date(item.expiresAt, "Policy/v2 expiresAt") }),
    contentSource: item.contentSource as UnifiedContentSource,
    capabilityCeiling: Object.freeze(
      item.capabilityCeiling.map(normalizeUnifiedPolicyCapability),
    ),
    credentialRequirement: validatePolicyCredentialRequirementV1(
      item.credentialRequirement,
    ),
    signature: Object.freeze({
      suite: "Ed25519" as const,
      signerDid: ownerDid,
      value: signature.value,
    }),
  });
  const unsigned = { ...policy } as Record<string, unknown>;
  delete unsigned.policyId;
  delete unsigned.signature;
  const digestHex = policyV2DigestHex(unsigned as UnsignedUnifiedPolicyV2);
  if (policy.policyId !== policyIdForDigestHex(digestHex)) {
    throw new Error("Policy/v2 policyId binding is invalid");
  }
  if (expectedPolicyCid !== undefined) {
    const cid = policyCidFromCanonicalBytes(
      new TextEncoder().encode(jcsCanonicalize(policy)),
    );
    if (cid !== expectedPolicyCid) throw new Error("Policy/v2 CID binding is invalid");
  }
  return policy;
}

function didKeyBytes(did: string): Uint8Array {
  const principal = did.split("#", 1)[0]!;
  if (!principal.startsWith("did:key:")) throw new Error("holder DID must be did:key");
  const material = base58btc.decode(principal.slice("did:key:".length));
  if (material.length !== 34 || material[0] !== 0xed || material[1] !== 0x01) {
    throw new Error("holder DID must contain an Ed25519 key");
  }
  return material.slice(2);
}

function envelopeFromVerified(
  verified: VerifiedCredential,
): IssuedCredentialEnvelope {
  const { verifiedAt: _verifiedAt, credentialDigest: _credentialDigest,
    statusCheckedAt: _statusCheckedAt, ...envelope } = verified;
  return envelope;
}

export function issuedCredentialEnvelopeFromVerified(
  verified: VerifiedCredential,
): IssuedCredentialEnvelope {
  return envelopeFromVerified(verified);
}

/** Sign the exact accountless v4 wire value. No account custody fields exist. */
export async function signPolicyCredentialPresentationV4(
  value: UnsignedPolicyCredentialPresentationV4,
  sign: (digest: Uint8Array) => Promise<Uint8Array>,
): Promise<PolicyCredentialPresentationV4> {
  const item = record(value, "Policy presentation v4");
  exactKeys(item, [
    "schema", "jti", "challengeId", "nonce", "policyCid", "nodeAudience",
    "holderDid", "subjectDid", "credentialDigest", "requirementDigest",
    "descriptorDigest", "requestedCapabilities", "issuedAt", "expiresAt",
  ], "Policy presentation v4");
  if (
    item.schema !== POLICY_PRESENTATION_V4_SCHEMA ||
    item.holderDid !== item.subjectDid ||
    !Array.isArray(item.requestedCapabilities)
  ) throw new Error("Policy presentation v4 is invalid");
  const holderDid = nonEmpty(item.holderDid, "Policy presentation v4 holder DID");
  didKeyBytes(holderDid);
  const unsigned = Object.freeze({
    schema: POLICY_PRESENTATION_V4_SCHEMA,
    jti: nonEmpty(item.jti, "Policy presentation v4 jti"),
    challengeId: nonEmpty(item.challengeId, "Policy presentation v4 challenge"),
    nonce: nonEmpty(item.nonce, "Policy presentation v4 nonce"),
    policyCid: nonEmpty(item.policyCid, "Policy presentation v4 policy CID"),
    nodeAudience: nonEmpty(item.nodeAudience, "Policy presentation v4 audience"),
    holderDid,
    subjectDid: holderDid,
    credentialDigest: nonEmpty(item.credentialDigest, "Policy presentation v4 credential digest"),
    requirementDigest: nonEmpty(item.requirementDigest, "Policy presentation v4 requirement digest"),
    descriptorDigest: nonEmpty(item.descriptorDigest, "Policy presentation v4 descriptor digest"),
    // The low-level signer preserves the frozen wire bytes exactly. The
    // policy-aware builder performs capability normalization and containment.
    requestedCapabilities: Object.freeze(item.requestedCapabilities as UnifiedPolicyCapability[]),
    issuedAt: date(item.issuedAt, "Policy presentation v4 issuedAt"),
    expiresAt: date(item.expiresAt, "Policy presentation v4 expiresAt"),
  });
  const digest = sha256(new TextEncoder().encode(
    POLICY_PRESENTATION_V4_DOMAIN + jcsCanonicalize(unsigned),
  ));
  const signature = await sign(digest);
  if (
    signature.length !== 64 ||
    !ed25519.verify(signature, digest, didKeyBytes(holderDid))
  ) throw new Error("policy presentation signature is invalid");
  return Object.freeze({
    ...unsigned,
    signature: Object.freeze({
      suite: "Ed25519" as const,
      signerDid: holderDid,
      value: encodeBase64Url(signature),
    }),
  });
}

export interface BuildPolicyCredentialPresentationV4Input {
  readonly policy: UnifiedPolicyV2;
  readonly policyCid: string;
  readonly challenge: PolicyChallengeV3;
  readonly requirement: CredentialRequirement;
  readonly credential: VerifiedCredential;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly sign: (digest: Uint8Array) => Promise<Uint8Array>;
  readonly now?: Date;
  readonly jti?: string;
}

export async function buildPolicyCredentialPresentationV4(
  input: BuildPolicyCredentialPresentationV4Input,
): Promise<PolicyCredentialPresentationV4> {
  const policy = validateUnifiedPolicyV2(input.policy, input.policyCid);
  const requirement = validateCredentialRequirement(input.requirement);
  const commitment = policy.credentialRequirement;
  if (isOrgMembershipRequirement(requirement)) {
    throw new Error("credential-profile-requires-account: org-membership credentials are admitted only with an account (presentation v3)");
  }
  const requirementDigest = await credentialRequirementDigest(requirement);
  const credentialDigest = await sha256Base64Url(input.credential.credential);
  if (
    requirementDigest !== commitment.requirementDigest ||
    input.credential.descriptorDigest !== committedDescriptorDigest(requirement, commitment, input.credential) ||
    input.credential.credentialDigest !== credentialDigest
  ) throw new Error("credential does not match the signed Policy/v2 requirement");
  const requestedCapabilities = input.requestedCapabilities.map(normalizeUnifiedPolicyCapability);
  if (
    requestedCapabilities.length === 0 ||
    requestedCapabilities.some((requested) =>
      !policy.capabilityCeiling.some((authority) =>
        unifiedPolicyCapabilityContains(authority, requested)))
  ) throw new Error("requested capabilities exceed the signed Policy/v2 ceiling");
  const holderDid = input.credential.holderDid;
  if (
    input.challenge.policyCid !== input.policyCid ||
    input.challenge.recipientDid !== holderDid ||
    input.credential.subjectDid !== holderDid ||
    typeof input.challenge.nodeAudience !== "string" ||
    input.challenge.nodeAudience.length === 0 ||
    typeof input.challenge.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(input.challenge.expiresAt))
  ) throw new Error("policy challenge binding is invalid");
  const now = input.now ?? new Date();
  const expiresAtMs = Math.min(
    now.getTime() + 60_000,
    Date.parse(input.challenge.expiresAt),
    Date.parse(input.credential.expiresAt),
  );
  if (expiresAtMs <= now.getTime()) throw new Error("policy challenge is expired");
  return signPolicyCredentialPresentationV4(Object.freeze({
    schema: POLICY_PRESENTATION_V4_SCHEMA,
    jti: input.jti ?? encodeBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    challengeId: input.challenge.challengeId,
    nonce: input.challenge.nonce,
    policyCid: input.policyCid,
    nodeAudience: input.challenge.nodeAudience,
    holderDid,
    subjectDid: holderDid,
    credentialDigest,
    requirementDigest,
    descriptorDigest: input.credential.descriptorDigest,
    requestedCapabilities: Object.freeze(requestedCapabilities),
    issuedAt: rfc3339Seconds(now),
    expiresAt: rfc3339Seconds(new Date(expiresAtMs)),
  }), input.sign);
}

export interface BuildPolicyCredentialPresentationV3Input {
  readonly policy: UnifiedPolicyV2;
  readonly policyCid: string;
  readonly challenge: PolicyChallengeV3;
  readonly requirement: CredentialRequirement;
  readonly credential: VerifiedCredential;
  readonly credentialSpaceOwnerDid: string;
  /**
   * The session key (did:key) that signs the presentation and receives the
   * session. Required for the org-membership family, whose credential names
   * the account instead. Other credentials name the session key themselves.
   */
  readonly recipientDid?: string;
  readonly requestedCapabilities: readonly UnifiedPolicyCapability[];
  readonly sign: (digest: Uint8Array) => Promise<Uint8Array>;
  readonly now?: Date;
  readonly jti?: string;
}

/** The did:key that holds the presentation and receives the session. */
function presentationHolderDid(
  requirement: CredentialRequirement,
  credential: Pick<VerifiedCredential, "holderDid">,
  recipientDid: string | undefined,
): string {
  if (isOrgMembershipRequirement(requirement)) {
    if (recipientDid === undefined) throw new Error("org-membership admission requires the recipient session DID");
    didKeyBytes(recipientDid);
    return recipientDid;
  }
  if (recipientDid !== undefined && recipientDid !== credential.holderDid) {
    throw new Error("recipient DID does not match the credential holder");
  }
  return credential.holderDid;
}

export async function buildPolicyCredentialPresentationV3(
  input: BuildPolicyCredentialPresentationV3Input,
): Promise<PolicyCredentialPresentationV3> {
  const policy = validateUnifiedPolicyV2(input.policy, input.policyCid);
  const requirement = validateCredentialRequirement(input.requirement);
  const commitment = policy.credentialRequirement;
  const requirementDigest = await credentialRequirementDigest(requirement);
  const credentialDigest = await sha256Base64Url(input.credential.credential);
  const descriptorDigest = committedDescriptorDigest(requirement, commitment, input.credential);
  if (
    requirementDigest !== commitment.requirementDigest ||
    descriptorDigest === undefined ||
    input.credential.descriptorDigest !== descriptorDigest ||
    input.credential.credentialDigest !== credentialDigest
  ) {
    throw new Error("credential does not match the signed Policy/v2 requirement");
  }
  const requestedCapabilities = input.requestedCapabilities.map(
    normalizeUnifiedPolicyCapability,
  );
  if (
    requestedCapabilities.length === 0 ||
    requestedCapabilities.some(
      (requested) =>
        !policy.capabilityCeiling.some((authority) =>
          unifiedPolicyCapabilityContains(authority, requested),
        ),
    )
  ) {
    throw new Error("requested capabilities exceed the signed Policy/v2 ceiling");
  }
  const challenge = input.challenge;
  const credentialSpaceOwnerDid = nonEmpty(
    input.credentialSpaceOwnerDid,
    "credential space owner DID",
  );
  // An org-membership credential names the account; the presentation names
  // the session key that signs it.
  const orgFamily = isOrgMembershipRequirement(requirement);
  const holderDid = presentationHolderDid(requirement, input.credential, input.recipientDid);
  if (
    orgFamily &&
    (!sameAccountPrincipal(input.credential.holderDid, credentialSpaceOwnerDid, "1") ||
      !sameAccountPrincipal(input.credential.subjectDid, credentialSpaceOwnerDid, "1"))
  ) {
    throw new Error("org-membership credential does not name the account");
  }
  if (
    challenge.policyCid !== input.policyCid ||
    challenge.recipientDid !== holderDid ||
    (!orgFamily && input.credential.subjectDid !== holderDid) ||
    typeof challenge.nodeAudience !== "string" ||
    challenge.nodeAudience.length === 0 ||
    typeof challenge.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(challenge.expiresAt))
  ) {
    throw new Error("policy challenge binding is invalid");
  }
  didKeyBytes(holderDid);
  const now = input.now ?? new Date();
  const challengeExpiry = Date.parse(challenge.expiresAt);
  const credentialExpiry = Date.parse(input.credential.expiresAt);
  const expiresAtMs = Math.min(
    now.getTime() + 60_000,
    challengeExpiry,
    credentialExpiry,
  );
  if (expiresAtMs <= now.getTime()) throw new Error("policy challenge is expired");
  const unsigned = Object.freeze({
    schema: POLICY_PRESENTATION_V3_SCHEMA,
    jti:
      input.jti ??
      encodeBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    policyCid: input.policyCid,
    nodeAudience: challenge.nodeAudience,
    holderDid,
    subjectDid: holderDid,
    credentialSpaceOwnerDid,
    credentialDigest,
    requirementDigest,
    descriptorDigest,
    requestedCapabilities: Object.freeze(requestedCapabilities),
    issuedAt: rfc3339Seconds(now),
    expiresAt: rfc3339Seconds(new Date(expiresAtMs)),
  });
  const digest = sha256(
    new TextEncoder().encode(
      POLICY_PRESENTATION_V3_DOMAIN + jcsCanonicalize(unsigned),
    ),
  );
  const signature = await input.sign(digest);
  if (
    signature.length !== 64 ||
    !ed25519.verify(signature, digest, didKeyBytes(holderDid))
  ) {
    throw new Error("policy presentation signature is invalid");
  }
  return Object.freeze({
    ...unsigned,
    signature: Object.freeze({
      suite: "Ed25519" as const,
      signerDid: holderDid,
      value: encodeBase64Url(signature),
    }),
  });
}

export interface AdmitPolicyCredentialV3Input
  extends Omit<BuildPolicyCredentialPresentationV3Input, "challenge"> {
  readonly policyRootCid: string;
  readonly enforcementRootCid: string;
  readonly nodeOrigin: string;
  /** Path to the embedded Node policy runtime. Defaults to `/policy/v3`. */
  readonly policyRuntimePath?: string;
  /** Root authorization CID of the recipient's active TinyCloud account session. */
  readonly accountAuthorizationCid: string;
  /** Recipient-owned `credentials` space covered by the account authorization. */
  readonly credentialSpaceId: string;
  /** See {@link AdmitPolicyCredentialV4Input.requestedExpiresAt}. */
  readonly requestedExpiresAt?: string | null;
  /** Opt in to plain `http:` on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) for local tests. */
  readonly allowInsecureLocalhost?: boolean;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface PolicyCredentialAdmissionV3 {
  readonly challenge: PolicyChallengeV3;
  readonly presentation: PolicyCredentialPresentationV3;
  readonly session: PolicySessionUcanV1;
}

/**
 * Present verified TC-463 output to the Policy/v3 admission ceremony.
 * Raw credential material appears only in the TLS POST body.
 */
export async function admitPolicyCredentialV3(
  input: AdmitPolicyCredentialV3Input,
): Promise<PolicyCredentialAdmissionV3> {
  const policy = validateUnifiedPolicyV2(input.policy, input.policyCid);
  const nodeOrigin = policyNodeOrigin(input.nodeOrigin, {
    allowInsecureLocalhost: input.allowInsecureLocalhost,
  });
  const accountAuthorizationCid = nonEmpty(
    input.accountAuthorizationCid,
    "account authorization CID",
  );
  const credentialSpaceId = nonEmpty(
    input.credentialSpaceId,
    "credential space ID",
  );
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const recipientDid = presentationHolderDid(
    validateCredentialRequirement(input.requirement),
    input.credential,
    input.recipientDid,
  );
  const challenge = await requestPolicyChallengeV3({
    nodeOrigin,
    policyRuntimePath: input.policyRuntimePath,
    policyCid: input.policyCid,
    recipientDid,
    requestedCapabilities: input.requestedCapabilities,
    fetch: fetchFn,
    signal: input.signal,
  });
  const presentation = await buildPolicyCredentialPresentationV3({
    ...input,
    policy,
    challenge,
  });
  const response = await postPolicyDelegation(
    fetchFn,
    new URL(`${policyRuntimeBasePath(input.policyRuntimePath)}/delegations`, nodeOrigin),
    {
      policyCid: input.policyCid,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      requirement: validateCredentialRequirement(input.requirement),
      credential: envelopeFromVerified(input.credential),
      accountAuthorizationCid,
      credentialSpaceId,
      presentation,
    },
    requestedSessionExpiry(input.requestedExpiresAt, policy),
    input.signal,
  );
  if (!response.ok) throw await httpResponseError(response, "policy delegation rejected");
  const value = record(await response.json(), "policy delegation");
  if (
    value.admitted !== true ||
    typeof value.sessionCid !== "string" ||
    typeof value.authorization !== "string"
  ) {
    throw new Error("policy delegation response is invalid");
  }
  const session = parsePolicySessionUcan(value.authorization, [
    input.policyRootCid,
    input.enforcementRootCid,
  ]);
  const expectedAttenuation = compactAttenuationForPolicyCapabilities(
    input.requestedCapabilities,
  );
  if (
    session.cid !== value.sessionCid ||
    session.aud !== recipientDid ||
    session.fact.policyCid !== input.policyCid ||
    session.fact.recipientDid !== recipientDid ||
    session.fact.policyDelegationCid !== input.policyRootCid ||
    session.fact.enforcementDelegationCid !== input.enforcementRootCid ||
    jcsCanonicalize(session.att) !== jcsCanonicalize(expectedAttenuation)
  ) {
    throw new Error("policy delegation signed binding is invalid");
  }
  input.signal?.throwIfAborted();
  return Object.freeze({ challenge, presentation, session });
}

export interface AdmitPolicyCredentialV4Input
  extends Omit<BuildPolicyCredentialPresentationV4Input, "challenge"> {
  readonly policyRootCid: string;
  readonly enforcementRootCid: string;
  readonly expectedNodeAudience: string;
  readonly expectedEnforcerDid: string;
  readonly nodeOrigin: string;
  /** Path to the embedded Node policy runtime. Defaults to `/policy/v3`. */
  readonly policyRuntimePath?: string;
  /**
   * How long the minted session should last. Defaults to the policy's own
   * expiry, the longest the Node will grant; it caps the session at the
   * policy, its roots and any account authorization. `null` asks for the
   * legacy 60-second session.
   */
  readonly requestedExpiresAt?: string | null;
  /** Opt in to plain `http:` on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) for local tests. */
  readonly allowInsecureLocalhost?: boolean;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface PolicyCredentialAdmissionV4 {
  readonly challenge: PolicyChallengeV3;
  readonly presentation: PolicyCredentialPresentationV4;
  readonly session: PolicySessionUcanV1;
  /** The ordinary delegation has been activated using Node's generic `/delegate`. */
  readonly delegationImported: true;
}

/** @internal */
export function validatePolicyCredentialAdmissionV4Authority(
  session: PolicySessionUcanV1,
  expected: { readonly nodeAudience: string; readonly enforcerDid: string },
): void {
  if (session.iss.split("#", 1)[0] !== expected.nodeAudience
    || session.fact.nodeAudience !== expected.nodeAudience
    || session.fact.enforcerDid !== expected.enforcerDid) throw new Error("policy delegation authority binding is invalid");
}

/** Accountless admission. The request deliberately has no account custody fields. */
export async function admitPolicyCredentialV4(
  input: AdmitPolicyCredentialV4Input,
): Promise<PolicyCredentialAdmissionV4> {
  const policy = validateUnifiedPolicyV2(input.policy, input.policyCid);
  if (isOrgMembershipRequirement(validateCredentialRequirement(input.requirement))) {
    throw new Error("credential-profile-requires-account: org-membership credentials are admitted only with an account (presentation v3)");
  }
  const nodeOrigin = policyNodeOrigin(input.nodeOrigin, {
    allowInsecureLocalhost: input.allowInsecureLocalhost,
  });
  const fetchFn = input.fetch ?? globalThis.fetch.bind(globalThis);
  const challenge = await requestPolicyChallengeV3({
    nodeOrigin,
    policyRuntimePath: input.policyRuntimePath,
    policyCid: input.policyCid,
    recipientDid: input.credential.holderDid,
    requestedCapabilities: input.requestedCapabilities,
    fetch: fetchFn,
    signal: input.signal,
  });
  const presentation = await buildPolicyCredentialPresentationV4({
    ...input,
    policy,
    challenge,
  });
  const response = await postPolicyDelegation(
    fetchFn,
    new URL(`${policyRuntimeBasePath(input.policyRuntimePath)}/delegations`, nodeOrigin),
    {
      policyCid: input.policyCid,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      requirement: validateCredentialRequirement(input.requirement),
      credential: envelopeFromVerified(input.credential),
      presentation,
    },
    requestedSessionExpiry(input.requestedExpiresAt, policy),
    input.signal,
  );
  if (!response.ok) throw await httpResponseError(response, "policy delegation rejected");
  const value = record(await response.json(), "policy delegation");
  if (
    value.admitted !== true ||
    typeof value.sessionCid !== "string" ||
    typeof value.authorization !== "string"
  ) throw new Error("policy delegation response is invalid");
  const session = parsePolicySessionUcan(value.authorization, [
    input.policyRootCid,
    input.enforcementRootCid,
  ]);
  const expectedAttenuation = compactAttenuationForPolicyCapabilities(input.requestedCapabilities);
  validatePolicyCredentialAdmissionV4Authority(session, {
    nodeAudience: input.expectedNodeAudience,
    enforcerDid: input.expectedEnforcerDid,
  });
  if (
    session.cid !== value.sessionCid ||
    session.aud !== input.credential.holderDid ||
    session.fact.policyCid !== input.policyCid ||
    session.fact.recipientDid !== input.credential.holderDid ||
    session.fact.policyDelegationCid !== input.policyRootCid ||
    session.fact.enforcementDelegationCid !== input.enforcementRootCid ||
    jcsCanonicalize(session.att) !== jcsCanonicalize(expectedAttenuation)
  ) throw new Error("policy delegation signed binding is invalid");
  const importResponse = await fetchFn(new URL("/delegate", nodeOrigin), {
    method: "POST",
    redirect: "error",
    signal: input.signal,
    headers: { Authorization: session.authorization },
  });
  if (!importResponse.ok) throw await httpResponseError(importResponse, "delegation import rejected");
  input.signal?.throwIfAborted();
  return Object.freeze({ challenge, presentation, session, delegationImported: true as const });
}

/**
 * The expiry to ask for, as whole-second RFC 3339 (the only form the Node
 * accepts), or undefined for the legacy 60-second session. A value within a
 * minute of now is not worth a request that clock skew could turn into a 400.
 * @internal
 */
export function requestedSessionExpiry(
  requested: string | null | undefined,
  policy: UnifiedPolicyV2,
): string | undefined {
  const value = requested === undefined ? policy.expiresAt : requested;
  if (value === null || value === undefined) return undefined;
  const seconds = Math.floor(Date.parse(value) / 1000);
  if (!Number.isFinite(seconds) || seconds <= Math.floor(Date.now() / 1000) + 60) return undefined;
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * POST a mint request. Nodes before 1.17.3 reject the unknown
 * `requestedExpiresAt` field with 422 before reading the request, so the
 * challenge is still unspent and the legacy request can follow.
 * @internal
 */
export async function postPolicyDelegation(
  fetchFn: typeof fetch,
  url: URL,
  body: Readonly<Record<string, unknown>>,
  requestedExpiresAt: string | undefined,
  signal: AbortSignal | undefined,
): Promise<Response> {
  const send = (payload: Readonly<Record<string, unknown>>) => fetchFn(url, {
    method: "POST",
    redirect: "error",
    signal,
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (requestedExpiresAt === undefined) return send(body);
  const response = await send({ ...body, requestedExpiresAt });
  if (response.status !== 422) return response;
  await response.body?.cancel().catch(() => undefined);
  return send(body);
}

function policyRuntimeBasePath(value: string | undefined): string {
  const path = value ?? "/policy/v3";
  if (!/^\/policy(?:\/[a-z0-9-]+)*$/.test(path)) {
    throw new Error("policy runtime path is invalid");
  }
  return path;
}
