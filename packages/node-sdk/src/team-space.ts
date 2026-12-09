import {
  admitPolicyCredentialV3,
  createOrgMembershipRequirement,
  policyCredentialCommitment,
  signUnifiedPolicyV2,
  teamSpaceCapabilityCeiling,
  teamSpaceMemberCapabilities,
  teamSpaceSharedResource,
  teamSpaceWriterAddress,
  validateCredentialRequirement,
  validateTeamSpace,
  type CredentialAccessGrant,
  type CredentialRequirement,
  type IKVService,
  type PolicySessionUcanV1,
  type RegisterPolicyV3Input,
  type RegisterPolicyV3Receipt,
  type TeamSpace,
  type UnifiedContentSource,
  type UnifiedPolicyCapability,
  type VerifiedCredential,
} from "@tinycloud/sdk-core";
import { encryptAddressedShareContent, planPathBoundShare, wrappedKeyDigestHex } from "@tinycloud/share-sdk";
import type { NamedKeyClient } from "./encryption-keys";
import { activateCompactRuntimeDelegation, type ValidatedRuntimeDelegation } from "./delegation";
import type { UnifiedOwnerRootInput, UnifiedOwnerRootReceipt } from "./TinyCloudNode";

/** A policy root lasts at most 31 days; grants default to 30. */
const DEFAULT_GRANT_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const TEAM_SPACE_KEY_ENVELOPE = "shared/team-space.key.json";

export interface GrantCredentialAccessInput {
  /** Who is admitted: any credential requirement (e.g. `createOrgMembershipRequirement`). */
  readonly requirement: CredentialRequirement;
  /** The pinned issuer of the credential. */
  readonly issuerDid: string;
  /** Pins one issuer key. Omitted: any key of `issuerDid` the node trusts. */
  readonly issuerKid?: string;
  /** Descriptor the credential is issued under. Not used for org membership, which commits to its paid row. */
  readonly descriptorDigest?: string;
  readonly contentSource: UnifiedContentSource;
  /** Everything an admitted holder may be granted. */
  readonly capabilities: readonly UnifiedPolicyCapability[];
  /** Default: 30 days from now (a policy root lasts at most 31 days). */
  readonly expiresAt?: Date;
}

export interface CreateTeamSpaceInput {
  /** Owned space to host the team space in. Default: the owned space named `name`. */
  readonly spaceId?: string;
  /** Name of the owned space to create or reuse when `spaceId` is omitted. Default: `team`. */
  readonly name?: string;
  /** The org whose members are admitted, and the descriptors of its paid and free membership rows. */
  readonly org: {
    readonly issuerDid: string;
    readonly descriptorDigests: { readonly paid: string; readonly free: string };
  };
  /** Disclosed membership claims a member must hold. Default: every member of the org. */
  readonly claims?: { readonly membershipType?: string; readonly role?: "member" | "admin" };
  /** Team-space id (16 to 64 of `a-z 0-9 _ -`). Default: a random id. */
  readonly teamSpaceId?: string;
  readonly expiresAt?: Date;
}

export interface JoinTeamSpaceInput {
  /** The handle the owner's `createTeamSpace` returned. */
  readonly teamSpace: TeamSpace;
  /** The member's verified org-membership credential (paid or free row), issued to the account. */
  readonly credential: VerifiedCredential;
  /** Request write on one key below the member's folder instead of the whole folder. */
  readonly writeKey?: string;
  /** See `admitPolicyCredentialV3`. Default: the policy's expiry. */
  readonly requestedExpiresAt?: string | null;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface TeamSpaceMembership {
  readonly teamSpace: TeamSpace;
  readonly session: PolicySessionUcanV1;
  readonly delegation: ValidatedRuntimeDelegation;
  /** `shared/<0x EIP-55 address>`: the folder this member writes. */
  readonly writerFolder: string;
  /** KV of the team space: read anything under `shared/`, write under `writerFolder`. */
  readonly kv: IKVService;
}

/** The parts of TinyCloudNode the team-space flows use. */
export interface TeamSpaceHost {
  readonly did: string;
  readonly address: string | undefined;
  readonly credentialHolderDid: string;
  readonly restorableSession: { readonly delegationCid?: string; readonly chainId?: number } | undefined;
  readonly keys: NamedKeyClient;
  activeNodeIdentity(): Promise<{ readonly origin: string; readonly nodeDid: string }>;
  createUnifiedOwnerRoot(input: UnifiedOwnerRootInput): Promise<UnifiedOwnerRootReceipt>;
  registerPolicy(params: Omit<RegisterPolicyV3Input, "nodeOrigin" | "fetch">): Promise<RegisterPolicyV3Receipt>;
  signSessionBytes(bytes: Uint8Array): Promise<Uint8Array>;
  ensureOwnedSpaceHosted(name: string): Promise<string>;
  credentialSpaceOwnerDid(spaceId: string): string;
  getDefaultEncryptionNetworkId(): string;
  kvForSpace(spaceId: string): IKVService;
}

function bareAuthorization(receipt: UnifiedOwnerRootReceipt): string {
  return receipt.delegationHeader.Authorization.replace(/^Bearer\s+/i, "");
}

export async function grantCredentialAccess(host: TeamSpaceHost, input: GrantCredentialAccessInput): Promise<CredentialAccessGrant> {
  const requirement = validateCredentialRequirement(input.requirement);
  const createdAt = new Date();
  const expiresAt = input.expiresAt ?? new Date(createdAt.getTime() + DEFAULT_GRANT_LIFETIME_MS);
  const commitment = await policyCredentialCommitment({
    requirement,
    issuerDid: input.issuerDid,
    ...(input.issuerKid === undefined ? {} : { issuerKid: input.issuerKid }),
    ...(input.descriptorDigest === undefined ? {} : { descriptorDigest: input.descriptorDigest }),
  });
  const ownerDid = host.credentialHolderDid;
  const signed = await signUnifiedPolicyV2({
    ownerDid,
    createdAt,
    expiresAt,
    contentSource: input.contentSource,
    capabilityCeiling: input.capabilities,
    credentialRequirement: commitment,
    sign: (digest) => host.signSessionBytes(digest),
  });
  const node = await host.activeNodeIdentity();
  const rootExpiry = signed.policy.expiresAt!;
  const common = {
    ownerDid,
    policyId: signed.policy.policyId,
    policyDigestHex: signed.policyDigestHex,
    policyCid: signed.policyCid,
    contentSourceDigestHex: signed.contentSourceDigestHex,
    capabilityCeilingHashHex: signed.capabilityCeilingHashHex,
    nativeProjectionHashHex: signed.nativeProjectionHashHex,
    notBefore: new Date(signed.policy.createdAt),
    expiresAt: new Date(rootExpiry),
    nodeAudience: node.nodeDid,
    // The roots carry the ceiling exactly as the policy lists it.
    capabilities: signed.policy.capabilityCeiling,
  };
  const policyRoot = await host.createUnifiedOwnerRoot({ ...common, role: "policy-authority", audienceDid: `did:tinycloud:policy:${signed.policyDigestHex}` });
  const enforcementRoot = await host.createUnifiedOwnerRoot({ ...common, role: "policy-enforcement", audienceDid: node.nodeDid });
  const registration = await host.registerPolicy({
    policyCid: signed.policyCid,
    policy: signed.policy as unknown as RegisterPolicyV3Input["policy"],
    policyRoot: { cid: policyRoot.cid, authorization: bareAuthorization(policyRoot), role: "policy-authority" },
    enforcementRoot: { cid: enforcementRoot.cid, authorization: bareAuthorization(enforcementRoot), role: "policy-enforcement" },
    contentSourceDigestHex: signed.contentSourceDigestHex,
    nativeProjectionHashHex: signed.nativeProjectionHashHex,
    rootExpiresAt: rootExpiry,
    enforcerDid: node.nodeDid,
    expectedNodeAudience: node.nodeDid,
  } as Omit<RegisterPolicyV3Input, "nodeOrigin" | "fetch">);
  if (registration.policyCid !== signed.policyCid || registration.policyRootCid !== policyRoot.cid || registration.enforcementRootCid !== enforcementRoot.cid) {
    throw new Error("Policy/v3 registration receipt is not bound to the published roots");
  }
  return Object.freeze({
    policy: signed.policy,
    policyCid: signed.policyCid,
    policyRootCid: policyRoot.cid,
    enforcementRootCid: enforcementRoot.cid,
    nodeOrigin: node.origin,
    nodeAudience: node.nodeDid,
    enforcerDid: node.nodeDid,
    requirement,
    expiresAt: rootExpiry,
  });
}

export async function createTeamSpace(host: TeamSpaceHost, input: CreateTeamSpaceInput): Promise<TeamSpace> {
  const requirement = createOrgMembershipRequirement({
    ...(input.claims === undefined ? {} : { claims: input.claims }),
    descriptorDigests: input.org.descriptorDigests,
  });
  const spaceId = input.spaceId ?? await host.ensureOwnedSpaceHosted(input.name ?? "team");
  const teamSpaceId = input.teamSpaceId ?? crypto.randomUUID();
  const sharedResource = teamSpaceSharedResource(spaceId);
  // The team-space key: a named key `share/<teamSpaceId>` on the owner's default network. Its envelope is
  // stored in the space so members open it with the decrypt grant; the policy records its wrapped-key digest.
  const plan = planPathBoundShare({ shareId: teamSpaceId, encryptionNetwork: host.getDefaultEncryptionNetworkId() });
  const manifest = new TextEncoder().encode(JSON.stringify({ teamSpaceId, spaceId }));
  const encrypted = await encryptAddressedShareContent({ plan, keys: host.keys, plaintext: manifest, metadata: { contentType: "application/json" } });
  const stored = await host.kvForSpace(spaceId).put(TEAM_SPACE_KEY_ENVELOPE, encrypted.storedBytes, { contentType: "application/vnd.tinycloud.encrypted-envelope+json" });
  if (!stored.ok) throw new Error(`team space key could not be stored: ${String((stored.error as { message?: unknown }).message ?? "unknown error")}`);
  const contentSource: UnifiedContentSource = {
    shareId: teamSpaceId,
    kvResource: sharedResource,
    selector: "prefix",
    encryptionNetwork: plan.encryptionNetwork,
    encryptionKeyPath: plan.keyPath,
    encryptedSymmetricKeyDigestHex: wrappedKeyDigestHex(encrypted.envelope.encryptedSymmetricKey),
    keyVersion: encrypted.envelope.keyVersion,
    mode: "mutable",
  };
  const grant = await grantCredentialAccess(host, {
    requirement,
    issuerDid: input.org.issuerDid,
    contentSource,
    capabilities: teamSpaceCapabilityCeiling({ spaceId, encryptionNetwork: plan.encryptionNetwork, teamSpaceId }),
    ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
  });
  return validateTeamSpace({
    ...grant,
    teamSpaceId,
    spaceId,
    sharedResource,
    encryptionNetwork: plan.encryptionNetwork,
    keyEnvelopePath: TEAM_SPACE_KEY_ENVELOPE,
  });
}

export async function joinTeamSpace(host: TeamSpaceHost & Parameters<typeof activateCompactRuntimeDelegation>[0], input: JoinTeamSpaceInput): Promise<TeamSpaceMembership> {
  const teamSpace = validateTeamSpace(input.teamSpace);
  const accountDid = host.did;
  const writer = teamSpaceWriterAddress(accountDid);
  const accountAuthorizationCid = host.restorableSession?.delegationCid;
  if (typeof accountAuthorizationCid !== "string" || accountAuthorizationCid.length === 0 || host.address === undefined) {
    throw new Error("Not signed in. Call signIn() first.");
  }
  const credentialSpaceId = await host.ensureOwnedSpaceHosted("credentials");
  const credentialSpaceOwnerDid = host.credentialSpaceOwnerDid(credentialSpaceId);
  const requestedCapabilities = teamSpaceMemberCapabilities({
    spaceId: teamSpace.spaceId,
    accountDid,
    encryptionNetwork: teamSpace.encryptionNetwork,
    teamSpaceId: teamSpace.teamSpaceId,
    ...(input.writeKey === undefined ? {} : { writeKey: input.writeKey }),
  });
  const admission = await admitPolicyCredentialV3({
    policy: teamSpace.policy,
    policyCid: teamSpace.policyCid,
    policyRootCid: teamSpace.policyRootCid,
    enforcementRootCid: teamSpace.enforcementRootCid,
    nodeOrigin: teamSpace.nodeOrigin,
    requirement: teamSpace.requirement,
    credential: input.credential,
    credentialSpaceOwnerDid,
    recipientDid: host.credentialHolderDid,
    accountAuthorizationCid,
    credentialSpaceId,
    requestedCapabilities,
    ...(input.requestedExpiresAt === undefined ? {} : { requestedExpiresAt: input.requestedExpiresAt }),
    sign: (digest) => host.signSessionBytes(digest),
    ...(input.fetch === undefined ? {} : { fetch: input.fetch }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const delegation = await activateCompactRuntimeDelegation(host, {
    authorization: admission.session.authorization,
    cid: admission.session.cid,
    host: teamSpace.nodeOrigin,
    ownerAddress: host.address,
    chainId: host.restorableSession?.chainId ?? 1,
  });
  return Object.freeze({
    teamSpace,
    session: admission.session,
    delegation,
    writerFolder: `shared/${writer}`,
    kv: host.kvForSpace(teamSpace.spaceId),
  });
}
