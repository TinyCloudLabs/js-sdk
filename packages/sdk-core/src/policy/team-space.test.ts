import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  createOrgMembershipRequirement,
  createXAccountCredentialRequirement,
  credentialMatchesRequirement,
  credentialRequirementDigest,
  sameAccountPrincipal,
  validateCredentialRequirement,
} from "../credentials/requirement";
import { normalizeShareRecipientTarget as normalizeRecipient } from "../delegations/share-envelope";
import { ShareRecipientTargetSchema } from "../delegations/recipient-types.schema";
import { jcsCanonicalize } from "./jcs";
import { admitPolicyCredentialV4, buildPolicyCredentialPresentationV4, policyV2DigestHex } from "./credential-admission";
import {
  compactAttenuationForPolicyCapabilities,
  isChecksummedEvmAddress,
  POLICY_CAPABILITY_V1_DOMAIN,
  unifiedNativeProjectionHashHex,
  writerPrefixContains,
  type UnifiedContentSource,
} from "./unified";
import {
  policyCapabilityCeilingHashHex,
  policyCredentialCommitment,
  signUnifiedPolicyV2,
  teamSpaceCapabilityCeiling,
  teamSpaceMemberCapabilities,
  teamSpaceWriterAddress,
  validateTeamSpace,
} from "./team-space";

const PAID = "A".repeat(43);
const FREE = "B".repeat(43);
const ISSUER = `did:web:o${"a".repeat(26)}.orgs.credentials.org`;
const ADDRESS = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const ACCOUNT = `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`;
const SPACE = "tinycloud:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed:team";
const NETWORK = "urn:tinycloud:encryption:did:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed:default";
const TEAM = "0f8fad5b-d9cb-469f-a165-70867728950e";
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

describe("org-membership requirement", () => {
  test("has the fixed shape: family profile, vct, 365-day freshness, paid then free rows", () => {
    const requirement = createOrgMembershipRequirement({ claims: { role: "member" }, descriptorDigests: { paid: PAID, free: FREE } });
    expect(requirement).toEqual({
      type: "TinyCloudCredentialRequirement",
      version: 1,
      profile: { id: "tinycloud.org-membership/v1", version: 1 },
      credentialType: { id: "opencredentials.org-membership/v1", version: 1 },
      claims: { role: "member" },
      maxAgeSeconds: 31_536_000,
      admittedRows: [
        { profile: { id: "tinycloud.org-membership/v1", version: 1 }, descriptorDigest: PAID },
        { profile: { id: "tinycloud.org-membership-free/v1", version: 1 }, descriptorDigest: FREE },
      ],
    });
    expect(createOrgMembershipRequirement({ descriptorDigests: { paid: PAID, free: FREE } }).claims).toEqual({});
  });

  test("refuses equal row digests, a free-row profile, bad claims and rows outside the org family", () => {
    expect(() => createOrgMembershipRequirement({ descriptorDigests: { paid: PAID, free: PAID } })).toThrow("distinct");
    expect(() => createOrgMembershipRequirement({ claims: { membershipType: "Bad Type" }, descriptorDigests: { paid: PAID, free: FREE } })).toThrow("claim");
    expect(() => createOrgMembershipRequirement({ claims: { role: "owner" as "admin" }, descriptorDigests: { paid: PAID, free: FREE } })).toThrow("claim");
    const base = createOrgMembershipRequirement({ descriptorDigests: { paid: PAID, free: FREE } });
    expect(() => validateCredentialRequirement({ ...base, profile: { id: "tinycloud.org-membership-free/v1", version: 1 } })).toThrow("free row");
    expect(() => validateCredentialRequirement({ ...base, admittedRows: [...base.admittedRows!].reverse() })).toThrow("paid row then the free row");
    expect(() => validateCredentialRequirement({ ...createXAccountCredentialRequirement({ xAccountId: "1" }), admittedRows: base.admittedRows })).toThrow("Only the org-membership family");
  });

  test("matches paid and free credentials of the same account, by row digest", () => {
    const requirement = createOrgMembershipRequirement({ claims: { role: "member" }, descriptorDigests: { paid: PAID, free: FREE } });
    const now = new Date("2026-06-01T00:00:00Z");
    const candidate = {
      profile: { id: "tinycloud.org-membership/v1", version: 1 },
      credentialType: { id: "opencredentials.org-membership/v1", version: 1 },
      claims: { role: "member" },
      holderDid: ACCOUNT,
      issuedAt: "2026-05-01T00:00:00Z",
      expiresAt: "2027-05-01T00:00:00Z",
      descriptorDigest: PAID,
    } as const;
    expect(credentialMatchesRequirement(requirement, candidate, `did:pkh:eip155:1:${ADDRESS}`, now)).toBe(true);
    expect(credentialMatchesRequirement(requirement, { ...candidate, profile: { id: "tinycloud.org-membership-free/v1", version: 1 }, descriptorDigest: FREE }, ACCOUNT, now)).toBe(true);
    expect(credentialMatchesRequirement(requirement, { ...candidate, descriptorDigest: FREE }, ACCOUNT, now)).toBe(false);
    expect(credentialMatchesRequirement(requirement, { ...candidate, claims: { role: "admin" } }, ACCOUNT, now)).toBe(false);
    expect(credentialMatchesRequirement(requirement, candidate, "did:pkh:eip155:10:" + ADDRESS, now)).toBe(false);
    // Org-membership requirements require chain 1 even when both DIDs name another chain.
    expect(credentialMatchesRequirement(requirement, { ...candidate, holderDid: `did:pkh:eip155:10:${ADDRESS}` }, `did:pkh:eip155:10:${ADDRESS}`, now)).toBe(false);
    expect(sameAccountPrincipal(ACCOUNT, `did:pkh:eip155:1:${ADDRESS}`)).toBe(true);
    // Mixed-case addresses must carry a valid EIP-55 checksum.
    const flipped = ADDRESS.slice(0, -1) + (ADDRESS.endsWith("d") ? "D" : "d");
    expect(sameAccountPrincipal(ACCOUNT, `did:pkh:eip155:1:${flipped}`)).toBe(false);
    expect(credentialMatchesRequirement(requirement, { ...candidate, holderDid: `did:pkh:eip155:1:${flipped}` }, ACCOUNT, now)).toBe(false);
  });
});

describe("X account requirement and recipient", () => {
  test("names x-verification/v2 and the numeric account id", () => {
    expect(createXAccountCredentialRequirement({ xAccountId: "783214" })).toEqual({
      type: "TinyCloudCredentialRequirement",
      version: 1,
      profile: { id: "tinycloud.x-verification/v2", version: 1 },
      credentialType: { id: "opencredentials.x-verification/v2", version: 1 },
      claims: { xAccountId: "783214" },
    });
    expect(() => createXAccountCredentialRequirement({ xAccountId: "@jack" })).toThrow("digits");
  });

  test("an xAccount recipient carries only digits", () => {
    expect(normalizeRecipient({ kind: "xAccount", xAccountId: "783214" })).toEqual({ kind: "xAccount", xAccountId: "783214" });
    expect(() => normalizeRecipient({ kind: "xAccount", xAccountId: "jack" })).toThrow();
    expect(ShareRecipientTargetSchema.safeParse({ kind: "xAccount", xAccountId: "783214" }).success).toBe(true);
    expect(ShareRecipientTargetSchema.safeParse({ kind: "xAccount", xAccountId: "jack" }).success).toBe(false);
  });
});

describe("writer-prefix", () => {
  test("contains only one checksummed writer folder below the entry", () => {
    const entry = `${SPACE}/kv/shared`;
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS}`)).toBe(true);
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS}/notes/a.md`)).toBe(true);
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS.toLowerCase()}/a`)).toBe(false);
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS}/../x`)).toBe(false);
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS}//x`)).toBe(false);
    expect(writerPrefixContains(entry, `${entry}/${ADDRESS}/a%2fb`)).toBe(false);
    expect(writerPrefixContains(entry, entry)).toBe(false);
    expect(isChecksummedEvmAddress(ADDRESS)).toBe(true);
  });

  test("the ceiling merges reads and writer-prefix writes on one resource; overlap is a duplicate", () => {
    const ceiling = teamSpaceCapabilityCeiling({ spaceId: SPACE, encryptionNetwork: NETWORK, teamSpaceId: TEAM });
    const attenuation = compactAttenuationForPolicyCapabilities(ceiling);
    const shared = `${SPACE}/kv/shared`;
    expect(Object.keys(attenuation).sort()).toEqual([`${NETWORK}/share/${TEAM}`, shared].sort());
    expect(Object.keys(attenuation[shared]!).sort()).toEqual(["tinycloud.kv/del", "tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata", "tinycloud.kv/put"]);
    expect(attenuation[shared]!["tinycloud.kv/put"]).toEqual([{ type: "xyz.tinycloud.resource/selector", kind: "prefix", value: shared }]);
    expect(() => compactAttenuationForPolicyCapabilities([
      ...ceiling,
      { kind: "kv", resource: shared, selector: "prefix", actions: ["tinycloud.kv/get"] },
    ])).toThrow("capability-duplicate");
    expect(() => compactAttenuationForPolicyCapabilities([
      { kind: "kv", resource: shared, selector: "prefix", actions: ["tinycloud.kv/get"] },
      { kind: "kv", resource: shared, selector: "exact", actions: ["tinycloud.kv/put"] },
    ])).toThrow("capability-duplicate");
    expect(unifiedNativeProjectionHashHex(ceiling)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("team space", () => {
  test("ceiling and member capabilities", () => {
    const ceiling = teamSpaceCapabilityCeiling({ spaceId: SPACE, encryptionNetwork: NETWORK, teamSpaceId: TEAM });
    expect(ceiling.map((capability) => capability.kind === "kv" ? capability.selector : capability.action).sort()).toEqual(["prefix", "tinycloud.encryption/decrypt", "writer-prefix"]);
    expect(teamSpaceWriterAddress(ACCOUNT)).toBe(ADDRESS);
    expect(() => teamSpaceWriterAddress("did:key:z6Mkexample")).toThrow();
    expect(() => teamSpaceWriterAddress(`did:pkh:eip155:10:${ADDRESS}`)).toThrow();
    const member = teamSpaceMemberCapabilities({ spaceId: SPACE, accountDid: ACCOUNT, encryptionNetwork: NETWORK, teamSpaceId: TEAM });
    expect(member[1]).toEqual({ kind: "kv", resource: `${SPACE}/kv/shared/${ADDRESS}`, selector: "prefix", actions: ["tinycloud.kv/del", "tinycloud.kv/put"] });
    const exact = teamSpaceMemberCapabilities({ spaceId: SPACE, accountDid: ACCOUNT, encryptionNetwork: NETWORK, teamSpaceId: TEAM, writeKey: "notes/a.md" });
    expect(exact[1]).toEqual({ kind: "kv", resource: `${SPACE}/kv/shared/${ADDRESS}/notes/a.md`, selector: "exact", actions: ["tinycloud.kv/del", "tinycloud.kv/put"] });
    expect(() => teamSpaceMemberCapabilities({ spaceId: SPACE, accountDid: ACCOUNT, encryptionNetwork: NETWORK, teamSpaceId: TEAM, writeKey: "../x" })).toThrow();
  });

  test("commitment, signed policy, digests and handle validation", async () => {
    const requirement = createOrgMembershipRequirement({ descriptorDigests: { paid: PAID, free: FREE } });
    const commitment = await policyCredentialCommitment({ requirement, issuerDid: ISSUER });
    expect(commitment).toEqual({
      type: commitment.type,
      version: 1,
      requirementDigest: await credentialRequirementDigest(requirement),
      descriptorDigest: PAID,
      issuerDid: ISSUER,
      profile: requirement.profile,
      credentialType: requirement.credentialType,
    });
    await expect(policyCredentialCommitment({ requirement, issuerDid: ISSUER, descriptorDigest: FREE })).rejects.toThrow("paid row");
    await expect(policyCredentialCommitment({ requirement: createXAccountCredentialRequirement({ xAccountId: "1" }), issuerDid: "did:web:issuer.credentials.org" })).rejects.toThrow("descriptor digest");

    const seed = sha256(new TextEncoder().encode("team-space-test"));
    const contentSource: UnifiedContentSource = {
      shareId: TEAM,
      kvResource: `${SPACE}/kv/shared`,
      selector: "prefix",
      encryptionNetwork: NETWORK,
      encryptionKeyPath: `share/${TEAM}`,
      encryptedSymmetricKeyDigestHex: "0".repeat(64),
      keyVersion: 1,
      mode: "mutable",
    };
    const ceiling = teamSpaceCapabilityCeiling({ spaceId: SPACE, encryptionNetwork: NETWORK, teamSpaceId: TEAM });
    const signed = await signUnifiedPolicyV2({
      ownerDid: ACCOUNT,
      createdAt: new Date("2026-06-01T00:00:00.400Z"),
      expiresAt: new Date("2026-07-01T00:00:00Z"),
      contentSource,
      capabilityCeiling: ceiling,
      credentialRequirement: commitment,
      sign: async (digest) => ed25519.sign(digest, seed),
    });
    expect(signed.policy.createdAt).toBe("2026-06-01T00:00:00Z");
    const { policyId: _id, signature, ...unsigned } = signed.policy;
    expect(policyV2DigestHex(unsigned)).toBe(signed.policyDigestHex);
    expect(ed25519.verify(Buffer.from(signature.value, "base64url"), Buffer.from(signed.policyDigestHex, "hex"), ed25519.getPublicKey(seed))).toBe(true);
    expect(signed.capabilityCeilingHashHex).toBe(hex(sha256(new TextEncoder().encode(POLICY_CAPABILITY_V1_DOMAIN + jcsCanonicalize(ceiling)))));
    expect(signed.capabilityCeilingHashHex).toBe(policyCapabilityCeilingHashHex(ceiling));
    expect(signed.nativeProjectionHashHex).toBe(unifiedNativeProjectionHashHex(ceiling));
    await expect(signUnifiedPolicyV2({ ownerDid: ACCOUNT, createdAt: new Date(), expiresAt: new Date(Date.now() + 1000), contentSource, capabilityCeiling: ceiling, credentialRequirement: commitment, sign: async () => new Uint8Array(32) })).rejects.toThrow("Ed25519");

    const handle = {
      teamSpaceId: TEAM,
      spaceId: SPACE,
      sharedResource: `${SPACE}/kv/shared`,
      encryptionNetwork: NETWORK,
      keyEnvelopePath: `shared/${TEAM}/team-space.key.json`,
      policy: signed.policy,
      policyCid: signed.policyCid,
      policyRootCid: "bafyroot",
      enforcementRootCid: "bafyenforce",
      nodeOrigin: "https://node.example",
      nodeAudience: "did:key:z6Mknode",
      enforcerDid: "did:key:z6Mknode",
      requirement,
      expiresAt: signed.policy.expiresAt,
    };
    expect(validateTeamSpace(JSON.parse(JSON.stringify(handle))).policyCid).toBe(signed.policyCid);
    expect(() => validateTeamSpace({ ...handle, teamSpaceId: "11111111-1111-4111-8111-111111111111" })).toThrow("not bound");
    expect(() => validateTeamSpace({ ...handle, encryptionNetwork: "urn:tinycloud:encryption:did:pkh:eip155:1:0x1111111111111111111111111111111111111111:default" })).toThrow("not bound");
    expect(() => validateTeamSpace({ ...handle, requirement: createXAccountCredentialRequirement({ xAccountId: "1" }) })).toThrow("org-membership");

    // Org-membership credentials are admitted only with an account: presentation v4 is refused.
    const v4 = {
      policy: signed.policy,
      policyCid: signed.policyCid,
      requirement,
      credential: {} as never,
      holderDid: ACCOUNT,
      sign: async () => new Uint8Array(64),
    };
    await expect(buildPolicyCredentialPresentationV4({ ...v4, challenge: {} as never } as never)).rejects.toThrow("credential-profile-requires-account");
    await expect(admitPolicyCredentialV4({ ...v4, policyRootCid: "a", enforcementRootCid: "b", expectedNodeAudience: "c", expectedEnforcerDid: "d", nodeOrigin: "https://node.example", fetch: (() => { throw new Error("no network"); }) as never } as never)).rejects.toThrow("credential-profile-requires-account");
  });
});
