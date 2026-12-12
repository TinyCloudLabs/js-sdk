import { canonicalDigest } from "./digest";
import { getAddress } from "../evm";
import { isCanonicalEmailDomain } from "./email-domain";
import { CredentialError } from "./errors";
import type { CredentialFlowDescriptor, CredentialRequirement, CredentialRequirementAdmittedRow, StoredCredentialRecord, VerifiedCredential } from "./types";

const ID = /^[a-z0-9][a-z0-9._-]{0,127}(?:\/v[1-9][0-9]{0,2})?$/;
const DIGEST = /^[A-Za-z0-9_-]{43}$/;

/** Profile id of the org-membership family (the paid row). */
export const ORG_MEMBERSHIP_PROFILE_ID = "tinycloud.org-membership/v1" as const;
/** Profile id of the free org-membership row. A requirement never names it as its profile. */
export const ORG_MEMBERSHIP_FREE_PROFILE_ID = "tinycloud.org-membership-free/v1" as const;
/** Credential type (`vct`) of both org-membership rows. */
export const ORG_MEMBERSHIP_CREDENTIAL_TYPE_ID = "opencredentials.org-membership/v1" as const;
/** `maxAgeSeconds` of every org-membership requirement: the paid row's 365-day lifetime. */
export const ORG_MEMBERSHIP_MAX_AGE_SECONDS = 31_536_000 as const;
/** Org issuer DIDs: `did:web:o` + 26 base32 characters + `.orgs.credentials.org`. */
export const ORG_ISSUER_DID_PATTERN = /^did:web:o[a-z2-7]{26}\.orgs\.credentials\.org$/;
/** A `membershipType` claim value. */
export const ORG_MEMBERSHIP_TYPE_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ORG_MEMBERSHIP_ROLES: readonly string[] = ["member", "admin"];

/** Profile id of the X account credential. */
export const X_VERIFICATION_PROFILE_ID = "tinycloud.x-verification/v2" as const;
/** Credential type (`vct`) of the X account credential. */
export const X_VERIFICATION_CREDENTIAL_TYPE_ID = "opencredentials.x-verification/v2" as const;
/** An X account id: the numeric, stable identifier of an X account. */
export const X_ACCOUNT_ID_PATTERN = /^[0-9]{1,20}$/;
export const EMAIL_CREDENTIAL_MAX_AGE_SECONDS = 3600 as const;
/** Matches the issuer's 300-second status freshness for mailbox proofs. */
export const EMAIL_DOMAIN_CREDENTIAL_MAX_AGE_SECONDS = 300 as const;
/** Claim names: the identifier alphabet plus camelCase (`emailDomain`). */
const CLAIM_NAME = /^[a-z0-9][A-Za-z0-9._-]{0,127}$/;

export function createEmailCredentialRequirement(input: {
  readonly email: string;
  readonly profile: CredentialRequirement["profile"];
  readonly credentialType: CredentialRequirement["credentialType"];
}): CredentialRequirement {
  return validateCredentialRequirement({
    type: "TinyCloudCredentialRequirement",
    version: 1,
    profile: input.profile,
    credentialType: input.credentialType,
    claims: { email: input.email },
    maxAgeSeconds: EMAIL_CREDENTIAL_MAX_AGE_SECONDS,
  });
}

/** Requirement satisfied by any proved mailbox whose issuer-derived domain equals `domain` exactly. */
export function createEmailDomainCredentialRequirement(input: {
  readonly domain: string;
  readonly profile: CredentialRequirement["profile"];
  readonly credentialType: CredentialRequirement["credentialType"];
}): CredentialRequirement {
  if (!isCanonicalEmailDomain(input.domain)) throw new CredentialError("UNSUPPORTED_PROFILE", "Email domain is not canonical");
  return validateCredentialRequirement({
    type: "TinyCloudCredentialRequirement",
    version: 1,
    profile: input.profile,
    credentialType: input.credentialType,
    claims: { emailDomain: input.domain },
    maxAgeSeconds: EMAIL_DOMAIN_CREDENTIAL_MAX_AGE_SECONDS,
  });
}

/**
 * Requirement admitting every holder of an org-membership credential (paid or free row) whose
 * disclosed claims equal `claims`. The issuer is pinned by the policy projection, not here.
 */
export function createOrgMembershipRequirement(input: {
  readonly claims?: { readonly membershipType?: string; readonly role?: "member" | "admin" };
  readonly descriptorDigests: { readonly paid: string; readonly free: string };
}): CredentialRequirement {
  const claims: Record<string, string> = {};
  if (input.claims?.membershipType !== undefined) claims.membershipType = input.claims.membershipType;
  if (input.claims?.role !== undefined) claims.role = input.claims.role;
  return validateCredentialRequirement({
    type: "TinyCloudCredentialRequirement",
    version: 1,
    profile: { id: ORG_MEMBERSHIP_PROFILE_ID, version: 1 },
    credentialType: { id: ORG_MEMBERSHIP_CREDENTIAL_TYPE_ID, version: 1 },
    claims,
    maxAgeSeconds: ORG_MEMBERSHIP_MAX_AGE_SECONDS,
    admittedRows: [
      { profile: { id: ORG_MEMBERSHIP_PROFILE_ID, version: 1 }, descriptorDigest: input.descriptorDigests.paid },
      { profile: { id: ORG_MEMBERSHIP_FREE_PROFILE_ID, version: 1 }, descriptorDigest: input.descriptorDigests.free },
    ],
  });
}

/** Requirement satisfied by the X account credential whose `xAccountId` equals `xAccountId` exactly. */
export function createXAccountCredentialRequirement(input: { readonly xAccountId: string }): CredentialRequirement {
  if (!X_ACCOUNT_ID_PATTERN.test(input.xAccountId)) throw new CredentialError("UNSUPPORTED_PROFILE", "X account id must be digits only");
  return validateCredentialRequirement({
    type: "TinyCloudCredentialRequirement",
    version: 1,
    profile: { id: X_VERIFICATION_PROFILE_ID, version: 1 },
    credentialType: { id: X_VERIFICATION_CREDENTIAL_TYPE_ID, version: 1 },
    claims: { xAccountId: input.xAccountId },
  });
}

/** Whether a requirement names the org-membership family. */
export function isOrgMembershipRequirement(requirement: Pick<CredentialRequirement, "profile">): boolean {
  return requirement.profile.id === ORG_MEMBERSHIP_PROFILE_ID;
}

/**
 * The admitted row a credential's signed profile selects. A requirement without rows admits only
 * its own profile (with no descriptor digest pinned here).
 */
export function admittedRowForProfile(requirement: CredentialRequirement, profile: { readonly id: string; readonly version: number }): CredentialRequirementAdmittedRow | undefined {
  return requirement.admittedRows?.find((row) => row.profile.id === profile.id && row.profile.version === profile.version);
}

export function validateCredentialRequirement(value: unknown): CredentialRequirement {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential requirement is invalid");
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !["type", "version", "profile", "credentialType", "claims", "maxAgeSeconds", "admittedRows"].includes(key)) || raw.type !== "TinyCloudCredentialRequirement" || raw.version !== 1) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential requirement version is unsupported");
  const pair = (candidate: unknown, label: string) => {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) throw new CredentialError("UNSUPPORTED_PROFILE", `${label} is invalid`);
    const item = candidate as Record<string, unknown>;
    if (Object.keys(item).length !== 2 || typeof item.id !== "string" || !ID.test(item.id) || item.version !== 1) throw new CredentialError("UNSUPPORTED_PROFILE", `${label} version is unsupported`);
    return { id: item.id, version: 1 as const };
  };
  if (typeof raw.claims !== "object" || raw.claims === null || Array.isArray(raw.claims)) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential claims are invalid");
  const claims: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw.claims as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) {
    if (!CLAIM_NAME.test(key) || typeof value !== "string" || value.length === 0 || value.length > 4096) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential claim is invalid");
    claims[key] = value;
  }
  if (raw.maxAgeSeconds !== undefined && (!Number.isSafeInteger(raw.maxAgeSeconds) || (raw.maxAgeSeconds as number) < 1)) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential freshness is invalid");
  const profile = pair(raw.profile, "profile");
  const credentialType = pair(raw.credentialType, "credentialType");
  if (profile.id === ORG_MEMBERSHIP_FREE_PROFILE_ID) throw new CredentialError("UNSUPPORTED_PROFILE", "A requirement names the org-membership family, not the free row");
  const orgFamily = profile.id === ORG_MEMBERSHIP_PROFILE_ID;
  let admittedRows: readonly CredentialRequirementAdmittedRow[] | undefined;
  if (orgFamily) {
    if (credentialType.id !== ORG_MEMBERSHIP_CREDENTIAL_TYPE_ID) throw new CredentialError("UNSUPPORTED_PROFILE", "Org-membership requirement names another credential type");
    for (const [key, value] of Object.entries(claims)) {
      if (key === "membershipType" ? !ORG_MEMBERSHIP_TYPE_PATTERN.test(value) : key === "role" ? !ORG_MEMBERSHIP_ROLES.includes(value) : true) throw new CredentialError("UNSUPPORTED_PROFILE", "Org-membership claim is invalid");
    }
    if (raw.maxAgeSeconds === undefined || (raw.maxAgeSeconds as number) > ORG_MEMBERSHIP_MAX_AGE_SECONDS) throw new CredentialError("UNSUPPORTED_PROFILE", "Org-membership freshness is invalid");
    admittedRows = orgAdmittedRows(raw.admittedRows, pair);
  } else {
    if (raw.admittedRows !== undefined) throw new CredentialError("UNSUPPORTED_PROFILE", "Only the org-membership family admits rows");
    if (Object.keys(claims).length === 0) throw new CredentialError("UNSUPPORTED_PROFILE", "Credential requirement names no claim");
  }
  return Object.freeze({ type: "TinyCloudCredentialRequirement", version: 1, profile, credentialType, claims: Object.freeze(claims), ...(raw.maxAgeSeconds === undefined ? {} : { maxAgeSeconds: raw.maxAgeSeconds as number }), ...(admittedRows === undefined ? {} : { admittedRows }) });
}

/** Exactly the paid row then the free row, each with its own pinned descriptor digest. */
function orgAdmittedRows(value: unknown, pair: (candidate: unknown, label: string) => { id: string; version: 1 }): readonly CredentialRequirementAdmittedRow[] {
  if (!Array.isArray(value) || value.length !== 2) throw new CredentialError("UNSUPPORTED_PROFILE", "Org-membership admitted rows are invalid");
  const rows = value.map((row, index) => {
    if (typeof row !== "object" || row === null || Array.isArray(row) || Object.keys(row).length !== 2) throw new CredentialError("UNSUPPORTED_PROFILE", "Admitted row is invalid");
    const item = row as Record<string, unknown>;
    const profile = pair(item.profile, "admitted row profile");
    if (profile.id !== [ORG_MEMBERSHIP_PROFILE_ID, ORG_MEMBERSHIP_FREE_PROFILE_ID][index]) throw new CredentialError("UNSUPPORTED_PROFILE", "Admitted rows must be the paid row then the free row");
    if (typeof item.descriptorDigest !== "string" || !DIGEST.test(item.descriptorDigest)) throw new CredentialError("UNSUPPORTED_PROFILE", "Admitted row descriptor digest is invalid");
    return Object.freeze({ profile: Object.freeze(profile), descriptorDigest: item.descriptorDigest });
  });
  if (rows[0]!.descriptorDigest === rows[1]!.descriptorDigest) throw new CredentialError("UNSUPPORTED_PROFILE", "Admitted rows must have distinct descriptor digests");
  return Object.freeze(rows);
}

export async function credentialRequirementDigest(requirement: CredentialRequirement): Promise<string> {
  return canonicalDigest(validateCredentialRequirement(requirement));
}

export function descriptorSatisfiesRequirement(descriptor: CredentialFlowDescriptor, requirement: CredentialRequirement): boolean {
  const requested = validateCredentialRequirement(requirement);
  const profileAdmitted = requested.admittedRows !== undefined
    ? admittedRowForProfile(requested, { id: descriptor.profile, version: descriptor.profileVersion }) !== undefined
    : descriptor.profile === requested.profile.id && descriptor.profileVersion === requested.profile.version;
  if (!profileAdmitted || descriptor.format.vct !== requested.credentialType.id || requested.credentialType.version !== 1) return false;
  const declared = new Map(descriptor.claims.map((claim) => [claim.name, claim]));
  return Object.keys(requested.claims).every((id) => declared.get(id)?.matching === "normalized_exact");
}

type MatchCandidate = Pick<StoredCredentialRecord | VerifiedCredential, "profile" | "credentialType" | "claims" | "holderDid" | "expiresAt" | "issuedAt"> & { readonly descriptorDigest?: string };

function parseEip155Principal(did: string): { readonly chain: string; readonly address: string } | undefined {
  const match = /^did:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/.exec(did);
  if (match === null) return undefined;
  const raw = match[2]!;
  const hex = raw.slice(2);
  const mixed = /[A-F]/.test(hex) && /[a-f]/.test(hex);
  const checksummed = getAddress(raw);
  if (mixed && checksummed !== raw) return undefined;
  return { chain: match[1]!, address: checksummed };
}

/**
 * `did:pkh:eip155:<chain>:0x<address>` principals compare by chain and address;
 * mixed-case addresses must carry a valid EIP-55 checksum.
 */
export function sameAccountPrincipal(left: string, right: string, requiredChain?: string): boolean {
  const a = parseEip155Principal(left);
  const b = parseEip155Principal(right);
  return (
    a !== undefined &&
    b !== undefined &&
    a.chain === b.chain &&
    (requiredChain === undefined || a.chain === requiredChain) &&
    a.address === b.address
  );
}

function matches(requirement: CredentialRequirement, candidate: MatchCandidate, holderDid: string, now: Date): boolean {
  if (requirement.admittedRows !== undefined) {
    const row = admittedRowForProfile(requirement, candidate.profile);
    if (
      row === undefined ||
      candidate.descriptorDigest !== row.descriptorDigest ||
      !sameAccountPrincipal(candidate.holderDid, holderDid, isOrgMembershipRequirement(requirement) ? "1" : undefined)
    ) return false;
  } else if (candidate.holderDid !== holderDid || candidate.profile.id !== requirement.profile.id || candidate.profile.version !== requirement.profile.version) return false;
  if (candidate.credentialType.id !== requirement.credentialType.id || candidate.credentialType.version !== requirement.credentialType.version) return false;
  if (new Date(candidate.expiresAt).getTime() <= now.getTime()) return false;
  if (requirement.maxAgeSeconds !== undefined && now.getTime() - new Date(candidate.issuedAt).getTime() > requirement.maxAgeSeconds * 1000) return false;
  return Object.entries(requirement.claims).every(([key, value]) => candidate.claims[key] === value);
}

/** For the org-membership family `holderDid` is the account, compared as a principal. */
export function credentialMatchesRequirement(requirement: CredentialRequirement, candidate: MatchCandidate, holderDid: string, now = new Date()): boolean {
  return matches(validateCredentialRequirement(requirement), candidate, holderDid, now);
}
