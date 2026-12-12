import { sha256 } from "@noble/hashes/sha256";
import { getAddress } from "../evm";
import { credentialRequirementDigest, isOrgMembershipRequirement, validateCredentialRequirement } from "../credentials/requirement";
import type { CredentialRequirement } from "../credentials/types";
import { jcsCanonicalize } from "./jcs";
import {
  POLICY_CAPABILITY_V1_DOMAIN,
  WRITER_PREFIX_SELECTOR,
  contentSourceDigestHex,
  normalizeUnifiedPolicyCapability,
  policyCidFromCanonicalBytes,
  policyIdForDigestHex,
  unifiedNativeProjectionHashHex,
  type UnifiedContentSource,
  type UnifiedPolicyCapability,
} from "./unified";
import {
  POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE,
  POLICY_V2_SCHEMA,
  policyV2DigestHex,
  validatePolicyCredentialRequirementV1,
  validateUnifiedPolicyV2,
  type PolicyCredentialRequirementV1,
  type UnifiedPolicyV2,
  type UnsignedUnifiedPolicyV2,
} from "./credential-admission";

/** The folder of a team space every member reads; each member writes under `shared/<0x EIP-55 address>/`. */
export const TEAM_SPACE_SHARED_PATH = "shared" as const;
export const TEAM_SPACE_READ_ACTIONS = Object.freeze(["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata"] as const);
export const TEAM_SPACE_WRITE_ACTIONS = Object.freeze(["tinycloud.kv/del", "tinycloud.kv/put"] as const);
const DECRYPT = "tinycloud.encryption/decrypt" as const;

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesFromHex(value: string): Uint8Array {
  return Uint8Array.from((value.match(/.{2}/g) ?? []).map((byte) => Number.parseInt(byte, 16)));
}

function sortCanonical<T>(values: readonly T[]): T[] {
  return [...values].sort((left, right) => {
    const a = jcsCanonicalize(left);
    const b = jcsCanonicalize(right);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function rfc3339Seconds(value: Date): string {
  return new Date(Math.floor(value.getTime() / 1000) * 1000).toISOString().replace(/\.000Z$/, "Z");
}

/** `<space>/kv/shared`: the resource every team-space capability is rooted at. */
export function teamSpaceSharedResource(spaceId: string): string {
  if (typeof spaceId !== "string" || spaceId.length === 0 || spaceId.includes("/")) throw new Error("team space id is invalid");
  return `${spaceId}/kv/${TEAM_SPACE_SHARED_PATH}`;
}

/** `<network>/share/<teamSpaceId>`: the one decrypt resource a team space grants. */
export function teamSpaceKeyResource(encryptionNetwork: string, teamSpaceId: string): string {
  return `${encryptionNetwork}/share/${teamSpaceId}`;
}

/**
 * The writer folder of an account: the EIP-55 address of a `did:pkh:eip155:1` account DID.
 * The node binds a writer-prefix grant to exactly this folder of the authenticated account.
 */
export function teamSpaceWriterAddress(accountDid: string): string {
  const match = /^did:pkh:eip155:1:(0x[0-9a-fA-F]{40})$/.exec(accountDid);
  if (match === null) throw new Error("team space writers are did:pkh:eip155:1 accounts");
  return getAddress(match[1]!);
}

/**
 * The capability ceiling of a team space: members read all of `shared/`, write only
 * under their own `shared/<address>/` folder, and decrypt with the team-space key.
 */
export function teamSpaceCapabilityCeiling(input: {
  readonly spaceId: string;
  readonly encryptionNetwork: string;
  readonly teamSpaceId: string;
}): UnifiedPolicyCapability[] {
  const resource = teamSpaceSharedResource(input.spaceId);
  return sortCanonical<UnifiedPolicyCapability>([
    { kind: "kv", resource, selector: "prefix", actions: [...TEAM_SPACE_READ_ACTIONS] },
    { kind: "kv", resource, selector: WRITER_PREFIX_SELECTOR, actions: [...TEAM_SPACE_WRITE_ACTIONS] },
    { kind: "encryption", resource: teamSpaceKeyResource(input.encryptionNetwork, input.teamSpaceId), action: DECRYPT },
  ].map(normalizeUnifiedPolicyCapability));
}

/**
 * What a member asks for at join: reads on `shared/`, writes on its own folder
 * (`prefix`), or on one deeper key (`exact`) when `writeKey` names it, and the
 * team-space decrypt key. One admission covers all of them.
 */
export function teamSpaceMemberCapabilities(input: {
  readonly spaceId: string;
  readonly accountDid: string;
  readonly encryptionNetwork: string;
  readonly teamSpaceId: string;
  /** A key below the member's folder, e.g. `notes/today.md`, to request write on that key only. */
  readonly writeKey?: string;
}): UnifiedPolicyCapability[] {
  const shared = teamSpaceSharedResource(input.spaceId);
  const folder = `${shared}/${teamSpaceWriterAddress(input.accountDid)}`;
  if (input.writeKey !== undefined && (input.writeKey.length === 0 || input.writeKey.split("/").some((part) => part.length === 0 || part === "." || part === ".."))) {
    throw new Error("team space write key is invalid");
  }
  return [
    { kind: "kv", resource: shared, selector: "prefix", actions: [...TEAM_SPACE_READ_ACTIONS] },
    input.writeKey === undefined
      ? { kind: "kv", resource: folder, selector: "prefix", actions: [...TEAM_SPACE_WRITE_ACTIONS] }
      : { kind: "kv", resource: `${folder}/${input.writeKey}`, selector: "exact", actions: [...TEAM_SPACE_WRITE_ACTIONS] },
    { kind: "encryption", resource: teamSpaceKeyResource(input.encryptionNetwork, input.teamSpaceId), action: DECRYPT },
  ].map(normalizeUnifiedPolicyCapability);
}

/**
 * The Policy/v2 credential commitment for `requirement`. An org-membership
 * requirement commits to its paid row's descriptor; any other requirement
 * needs `descriptorDigest`. `issuerKid` pins one key; omitted, any key of the
 * issuer the node trusts is accepted.
 */
export async function policyCredentialCommitment(input: {
  readonly requirement: CredentialRequirement;
  readonly issuerDid: string;
  readonly issuerKid?: string;
  readonly descriptorDigest?: string;
}): Promise<PolicyCredentialRequirementV1> {
  const requirement = validateCredentialRequirement(input.requirement);
  const org = isOrgMembershipRequirement(requirement);
  const descriptorDigest = org ? requirement.admittedRows![0]!.descriptorDigest : input.descriptorDigest;
  if (descriptorDigest === undefined) throw new Error("credential descriptor digest is required");
  if (org && input.descriptorDigest !== undefined && input.descriptorDigest !== descriptorDigest) {
    throw new Error("org-membership policies commit to the paid row's descriptor");
  }
  return validatePolicyCredentialRequirementV1({
    type: POLICY_CREDENTIAL_REQUIREMENT_V1_TYPE,
    version: 1,
    requirementDigest: await credentialRequirementDigest(requirement),
    descriptorDigest,
    issuerDid: input.issuerDid,
    ...(input.issuerKid === undefined ? {} : { issuerKid: input.issuerKid }),
    profile: requirement.profile,
    credentialType: requirement.credentialType,
  });
}

/** SHA-256 over the capability ceiling exactly as the policy lists it. */
export function policyCapabilityCeilingHashHex(ceiling: readonly UnifiedPolicyCapability[]): string {
  return hex(sha256(new TextEncoder().encode(POLICY_CAPABILITY_V1_DOMAIN + jcsCanonicalize(ceiling))));
}

export interface SignedUnifiedPolicyV2 {
  readonly policy: UnifiedPolicyV2;
  readonly policyCid: string;
  readonly policyDigestHex: string;
  readonly contentSourceDigestHex: string;
  readonly capabilityCeilingHashHex: string;
  readonly nativeProjectionHashHex: string;
}

/** Sign a Policy/v2 with the owner's session key and derive the digests its owner roots commit to. */
export async function signUnifiedPolicyV2(input: {
  readonly ownerDid: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly contentSource: UnifiedContentSource;
  readonly capabilityCeiling: readonly UnifiedPolicyCapability[];
  readonly credentialRequirement: PolicyCredentialRequirementV1;
  readonly sign: (digest: Uint8Array) => Promise<Uint8Array>;
}): Promise<SignedUnifiedPolicyV2> {
  const capabilityCeiling = input.capabilityCeiling.map(normalizeUnifiedPolicyCapability);
  const unsigned: UnsignedUnifiedPolicyV2 = {
    schema: POLICY_V2_SCHEMA,
    ownerDid: input.ownerDid,
    createdAt: rfc3339Seconds(input.createdAt),
    expiresAt: rfc3339Seconds(input.expiresAt),
    contentSource: input.contentSource,
    capabilityCeiling,
    credentialRequirement: validatePolicyCredentialRequirementV1(input.credentialRequirement),
  };
  const policyDigestHex = policyV2DigestHex(unsigned);
  const signature = await input.sign(bytesFromHex(policyDigestHex));
  if (signature.byteLength !== 64) throw new Error("policy signature must be Ed25519");
  let value = "";
  for (const byte of signature) value += String.fromCharCode(byte);
  const policy = validateUnifiedPolicyV2({
    ...unsigned,
    policyId: policyIdForDigestHex(policyDigestHex),
    signature: { suite: "Ed25519", signerDid: input.ownerDid, value: btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") },
  });
  return {
    policy,
    policyCid: policyCidFromCanonicalBytes(new TextEncoder().encode(jcsCanonicalize(policy))),
    policyDigestHex,
    contentSourceDigestHex: contentSourceDigestHex(input.contentSource),
    capabilityCeilingHashHex: policyCapabilityCeilingHashHex(capabilityCeiling),
    nativeProjectionHashHex: unifiedNativeProjectionHashHex(capabilityCeiling),
  };
}

/**
 * What a member needs to join a team space or any credential-gated grant:
 * the signed policy, its roots and the node that enforces it. It carries no
 * secret and may be handed out as is.
 */
export interface CredentialAccessGrant {
  readonly policy: UnifiedPolicyV2;
  readonly policyCid: string;
  readonly policyRootCid: string;
  readonly enforcementRootCid: string;
  readonly nodeOrigin: string;
  readonly nodeAudience: string;
  readonly enforcerDid: string;
  readonly requirement: CredentialRequirement;
  readonly expiresAt: string;
}

export interface TeamSpace extends CredentialAccessGrant {
  readonly teamSpaceId: string;
  readonly spaceId: string;
  /** `<space>/kv/shared`. */
  readonly sharedResource: string;
  readonly encryptionNetwork: string;
  /** Path (in the space) of the team-space key envelope members open with the decrypt grant. */
  readonly keyEnvelopePath: string;
}

/** Validate a team-space handle received from its owner. */
export function validateTeamSpace(value: unknown): TeamSpace {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("team space is invalid");
  const item = value as Record<string, unknown>;
  const policy = validateUnifiedPolicyV2(item.policy, typeof item.policyCid === "string" ? item.policyCid : "");
  const requirement = validateCredentialRequirement(item.requirement);
  const strings = ["teamSpaceId", "spaceId", "sharedResource", "encryptionNetwork", "keyEnvelopePath", "policyCid", "policyRootCid", "enforcementRootCid", "nodeOrigin", "nodeAudience", "enforcerDid", "expiresAt"] as const;
  for (const key of strings) if (typeof item[key] !== "string" || (item[key] as string).length === 0) throw new Error(`team space ${key} is invalid`);
  if (
    item.sharedResource !== teamSpaceSharedResource(item.spaceId as string) ||
    policy.contentSource.kvResource !== item.sharedResource ||
    policy.contentSource.shareId !== item.teamSpaceId ||
    policy.contentSource.encryptionNetwork !== item.encryptionNetwork
  ) {
    throw new Error("team space is not bound to its policy");
  }
  if (!isOrgMembershipRequirement(requirement)) {
    throw new Error("team space requires an org-membership requirement");
  }
  return Object.freeze({
    ...(Object.fromEntries(strings.map((key) => [key, item[key]])) as Record<(typeof strings)[number], string>),
    policy,
    requirement,
  });
}

