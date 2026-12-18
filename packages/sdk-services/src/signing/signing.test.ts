import { describe, expect, it } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha256";
import { canonicalHashHex, hexDecode, hexEncode, utf8Encode } from "../encryption/canonical";
import {
  ACCOUNT_BINDING_DOMAIN,
  DEFAULT_WITNESS_ORIGINS,
  DELEGABLE_SIGNING_ABILITIES,
  EMAIL_CREDENTIAL_VCT,
  EMAIL_HELD_PROFILE_ID,
  EMAIL_KEY_HELD_PROFILE_ID,
  KEY_BINDING_DOMAIN,
  MAX_SIGNING_REBIND_TTL_SECONDS,
  REBIND_AUDIENCE,
  REBIND_BATCH_APPROVAL_SCHEMA,
  REBIND_CHALLENGE_TYPE,
  REBIND_OWNER_APPROVAL_TYPE,
  REBIND_RESULT_TYPE,
  REBIND_SOURCE_PROOF_TYPE,
  REBIND_TARGET_POP_TYPE,
  SIGNING_FEATURE,
  SIGNING_KEY_BLOCK_ABILITY,
  SIGNING_KEY_CREATE_ABILITY,
  SIGNING_KEY_DELETE_ABILITY,
  SIGNING_KEY_PURPOSE,
  SIGNING_KEY_UNBLOCK_ABILITY,
  SIGNING_REBIND_FACT_TYPE,
  SIGNING_REBIND_URI_PREFIX,
  SIGNING_SIGN_KB_JWT_ABILITY,
  SigningKeyClient,
  SigningKeyError,
  SigningResourceError,
  SigningValidationError,
  assertOpaqueAppAlias,
  assertOpaqueBindingId,
  assertValidSigningAudience,
  assertValidWitnessAudience,
  bucketRebindIssuedAt,
  buildRebindOwnerApprovalSigningInput,
  buildRebindSourceProofSigningInput,
  buildRebindTargetPopSigningInput,
  buildSigningKbJwtFacts,
  buildSigningKeyAdminFacts,
  buildSigningKeyDeleteFacts,
  buildSigningRebindFacts,
  buildSigningRebindRecapResource,
  buildSigningRebindSiweAuth,
  buildSigningRebindSiweStatement,
  buildSigningRebindSiweUri,
  buildWitnessRebindChallengeRequest,
  buildWitnessRebindRequest,
  clampRebindExpiryDown,
  clampSigningCaveats,
  computeRebindCredentialHash,
  createOpaqueAppAlias,
  decodeBase64UrlBytes,
  encodeBase64UrlBytes,
  formatOpaqueComputeInvokePath,
  formatSigningKeyResource,
  formatSigningPrefixResource,
  isOpaqueAppAlias,
  nodeSupportsSigningKeys,
  parseSigningDidKey,
  parseSigningResource,
  signingDidKeyFromPublicKey,
  signingJwkFromPublicKey,
  signingResourceContains,
  validateRebindBatchRenewalRequest,
  validateSigningCaveats,
  validateWitnessRebindChallengeResponse,
  validateWitnessRebindResponse,
  type RebindOwnerApprovalPayload,
  type SigningCaveats,
  type SigningCrypto,
  type SigningKeyClientConfig,
  type SigningKeyInvocationInput,
  type SigningRebindWindow,
} from "./index";

// Anvil test account 0
const OWNER_SECKEY = hexDecode("ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const OWNER = "did:pkh:eip155:1:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const OTHER_OWNER = "did:pkh:eip155:1:0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

const ISSUER_DID = "did:web:issuer.credentials.org";
const ISSUER_KID = `${ISSUER_DID}#controller`;
const ISSUER_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 7);
const ISSUER_PUB = ed25519.getPublicKey(ISSUER_SEED);

const KEY_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 11);
const KEY_PUB = ed25519.getPublicKey(KEY_SEED);
const KEY_DID = signingDidKeyFromPublicKey(KEY_PUB);
const KEY_JWK = signingJwkFromPublicKey(KEY_PUB);

const KEY_SEED_2 = Uint8Array.from({ length: 32 }, (_, i) => i + 31);
const KEY_PUB_2 = ed25519.getPublicKey(KEY_SEED_2);
const KEY_DID_2 = signingDidKeyFromPublicKey(KEY_PUB_2);
const KEY_JWK_2 = signingJwkFromPublicKey(KEY_PUB_2);

const HOST = "https://node.test";
const NODE_DID = "did:key:z6MkpNodeTestKey";
const PATH = "email-forum";
const KEY_URN = formatSigningKeyResource(OWNER, PATH);
const AUDIENCE = "https://forum.example.com";
const NONCE = "AbCdEfGhIjKlMnOpQrSt12";
const CHALLENGE_HEX_NONCE = "5b1f0c2d3e4a59687f8091a2b3c4d5e6f708192a3b4c5d6e";
const CHALLENGE_HEX_NONCE_2 = "6b1f0c2d3e4a59687f8091a2b3c4d5e6f708192a3b4c5d6f";

const encJson = (value: unknown) => encodeBase64UrlBytes(utf8Encode(JSON.stringify(value)));

function personalSign(signingInput: string, privKey: Uint8Array = OWNER_SECKEY): string {
  const body = utf8Encode(signingInput);
  const prefix = utf8Encode(`\x19Ethereum Signed Message:\n${body.length}`);
  const full = new Uint8Array(prefix.length + body.length);
  full.set(prefix, 0);
  full.set(body, prefix.length);
  const sig = secp256k1.sign(keccak_256(full), privKey);
  return `0x${hexEncode(sig.toCompactRawBytes())}${(27 + sig.recovery).toString(16)}`;
}

function ed25519SignB64u(signingInput: string, seed: Uint8Array): string {
  return encodeBase64UrlBytes(ed25519.sign(utf8Encode(signingInput), seed));
}

function isoUtc(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function makeSignedSdJwt(opts: {
  profile: typeof EMAIL_HELD_PROFILE_ID | typeof EMAIL_KEY_HELD_PROFILE_ID;
  sub: string;
  jti?: string;
  iat?: number;
  exp?: number;
  claims?: [string, string][];
  cnfJwk?: ReturnType<typeof signingJwkFromPublicKey>;
  issuerSeed?: Uint8Array;
  issuerKid?: string;
}): string {
  const now = 1_767_225_600;
  const iat = opts.iat ?? now;
  const exp = opts.exp ?? now + 365 * 86_400;
  const discs = (opts.claims ?? [["emailDomain", "tinycloud.xyz"]]).map(([name, val], idx) =>
    encJson([`salt_${idx}_${name}`, name, val]),
  );
  const digests = discs.map((d) => encodeBase64UrlBytes(sha256(utf8Encode(d))));
  const headerB64 = encJson({ alg: "EdDSA", typ: "vc+sd-jwt", kid: opts.issuerKid ?? ISSUER_KID });
  const payload: Record<string, unknown> = {
    iss: ISSUER_DID,
    sub: opts.sub,
    iat,
    nbf: iat,
    exp,
    jti: opts.jti ?? "urn:uuid:11111111-1111-4111-8111-111111111111",
    vct: EMAIL_CREDENTIAL_VCT,
    profile: opts.profile,
    profileVersion: 1,
    holderBinding: {
      did: opts.sub,
      signingDomain: opts.profile === EMAIL_KEY_HELD_PROFILE_ID ? KEY_BINDING_DOMAIN : ACCOUNT_BINDING_DOMAIN,
    },
    ...(opts.profile === EMAIL_KEY_HELD_PROFILE_ID
      ? { cnf: { jwk: opts.cnfJwk ?? KEY_JWK } }
      : {}),
    status: { method: "none" },
    _sd_alg: "sha-256",
    _sd: digests,
  };
  const payloadB64 = encJson(payload);
  const sig = ed25519SignB64u(`${headerB64}.${payloadB64}`, opts.issuerSeed ?? ISSUER_SEED);
  return [`${headerB64}.${payloadB64}.${sig}`, ...discs, ""].join("~");
}

function signKbJwtToken(spec: {
  sdJwtWithoutKb: string;
  aud?: string;
  nonce?: string;
  iat?: number;
  sdHash?: string;
  typ?: string;
  alg?: string;
  seed?: Uint8Array;
}): string {
  const headerB64 = encJson({ alg: spec.alg ?? "EdDSA", typ: spec.typ ?? "kb+jwt" });
  const payloadB64 = encJson({
    aud: spec.aud ?? AUDIENCE,
    iat: spec.iat ?? 1_760_000_000,
    nonce: spec.nonce ?? NONCE,
    sd_hash: spec.sdHash ?? encodeBase64UrlBytes(sha256(utf8Encode(spec.sdJwtWithoutKb))),
  });
  const sig = ed25519SignB64u(`${headerB64}.${payloadB64}`, spec.seed ?? KEY_SEED);
  return `${headerB64}.${payloadB64}.${sig}`;
}

const cryptoImpl: SigningCrypto = {
  sha256: (bytes) => sha256(bytes),
  randomBytes: (len) => Uint8Array.from({ length: len }, (_, i) => (i * 17 + 5) & 0xff),
};

describe("tinycloud.signing resource URN grammar & did:key guard", () => {
  it("parses, formats, and checks containment for pkh and did:key owners", () => {
    const pkhKey = parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/${PATH}`);
    expect(pkhKey).toEqual({
      kind: "key",
      ownerDid: OWNER,
      namespace: "credentials",
      scopeId: `urn:tinycloud:signing:${OWNER}:credentials`,
      path: PATH,
    });

    const didKeyRes = formatSigningKeyResource(KEY_DID, "apps/forum/email-holder");
    expect(parseSigningResource(didKeyRes)).toEqual({
      kind: "key",
      ownerDid: KEY_DID,
      namespace: "credentials",
      scopeId: `urn:tinycloud:signing:${KEY_DID}:credentials`,
      path: "apps/forum/email-holder",
    });

    const prefix = formatSigningPrefixResource(OWNER, "apps");
    expect(signingResourceContains(prefix, formatSigningKeyResource(OWNER, "apps/forum"))).toBe(true);
    expect(signingResourceContains(prefix, formatSigningKeyResource(OWNER, "apps2"))).toBe(false);
    expect(signingResourceContains(KEY_URN, KEY_URN)).toBe(true);
    expect(signingResourceContains(KEY_URN, formatSigningKeyResource(OWNER, "other"))).toBe(false);
    expect(signingResourceContains(prefix, formatSigningKeyResource(KEY_DID, "apps/forum"))).toBe(false);
  });

  it("rejects non-canonical owners, disallowed DID methods, malformed paths, and non-47-char did:key", () => {
    expect(parseSigningDidKey(KEY_DID)?.did).toBe(KEY_DID);
    expect(parseSigningDidKey(`did:key:z${KEY_DID.slice("did:key:z".length, -1)}`)).toBeNull();
    expect(parseSigningDidKey(`did:key:z${KEY_DID.slice("did:key:z".length)}a`)).toBeNull();
    expect(parseSigningDidKey(`did:key:z${"6".repeat(50_000)}`)).toBeNull();

    // Error messages never echo raw wallet addresses
    try {
      formatSigningKeyResource(OWNER.toLowerCase(), PATH);
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(SigningResourceError);
      expect((error as Error).message).not.toContain("f39f");
      expect((error as Error).message).not.toContain("f39F");
    }

    expect(() => formatSigningKeyResource("did:ethr:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", PATH)).toThrow(
      SigningResourceError,
    );
    expect(() => formatSigningKeyResource("did:web:example.com", PATH)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:other/${PATH}`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/../secret`)).toThrow(
      SigningResourceError,
    );
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/a/b/c/d/e/f/g/h/i`)).toThrow(
      SigningResourceError,
    );
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/BadCase`)).toThrow(
      SigningResourceError,
    );
  });

  it("gates on exact signing-keys-v1 /info feature", () => {
    expect(nodeSupportsSigningKeys({ features: [SIGNING_FEATURE] })).toBe(true);
    expect(nodeSupportsSigningKeys({ features: ["encryption-named-keys-v1"] })).toBe(false);
    expect(nodeSupportsSigningKeys(null)).toBe(false);
  });

  it("excludes key.unblock and key.delete from DELEGABLE_SIGNING_ABILITIES", () => {
    expect(DELEGABLE_SIGNING_ABILITIES).toEqual([
      SIGNING_KEY_CREATE_ABILITY,
      SIGNING_SIGN_KB_JWT_ABILITY,
      SIGNING_KEY_BLOCK_ABILITY,
    ]);
    expect(DELEGABLE_SIGNING_ABILITIES).not.toContain(SIGNING_KEY_UNBLOCK_ABILITY);
    expect(DELEGABLE_SIGNING_ABILITIES).not.toContain(SIGNING_KEY_DELETE_ABILITY);
  });
});

describe("opaque app aliases, witness origin denylist, signing caveats, and clamping", () => {
  it("refuses 0x prefixes and any 40-hex run in both appAlias and bindingId", () => {
    const alias = createOpaqueAppAlias((n) => Uint8Array.from({ length: n }, (_, i) => i + 1));
    expect(isOpaqueAppAlias(alias)).toBe(true);
    expect(assertOpaqueBindingId("prove-email-domain")).toBe("prove-email-domain");
    expect(formatOpaqueComputeInvokePath(alias, "prove-email-domain")).toBe(
      `/${alias}/compute/bindings/prove-email-domain`,
    );
    expect(assertOpaqueAppAlias("tcsa_abcdef234567abcdef234567abcdef23")).toBe(
      "tcsa_abcdef234567abcdef234567abcdef23",
    );

    const bare40Hex = "f39fd6e51aad88f6f4ce6ab8827279cfffb92266";
    for (const badAlias of [
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      "app_0xf39fd6e5",
      bare40Hex,
      `app_${bare40Hex}`,
      "did:pkh:eip155:1:0x1111",
      "short",
      "bad/alias",
    ]) {
      expect(isOpaqueAppAlias(badAlias)).toBe(false);
      expect(() => assertOpaqueAppAlias(badAlias)).toThrow(SigningValidationError);
    }

    for (const badBinding of [bare40Hex, `b_${bare40Hex}`, "0xf39fd6", "b_0x1234", "did:key:z123"]) {
      expect(() => assertOpaqueBindingId(badBinding)).toThrow(SigningValidationError);
      expect(() => formatOpaqueComputeInvokePath(alias, badBinding)).toThrow(SigningValidationError);
    }
  });

  it("includes https://witness.credentials.org and always merges custom witnessOrigins with defaults", () => {
    expect(DEFAULT_WITNESS_ORIGINS).toContain("https://witness.credentials.org");
    expect(DEFAULT_WITNESS_ORIGINS).toContain("https://staging-witness.credentials.org");
    expect(DEFAULT_WITNESS_ORIGINS).toContain("https://dev-witness.credentials.org");
    expect(DEFAULT_WITNESS_ORIGINS).toContain("https://issuer.credentials.org");
    expect(DEFAULT_WITNESS_ORIGINS).toContain("https://credentials.org");

    const valid: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };

    for (const customList of [undefined, [], ["https://custom-witness.example"]]) {
      for (const witness of DEFAULT_WITNESS_ORIGINS) {
        expect(() => assertValidSigningAudience(witness, customList)).toThrow(SigningValidationError);
        expect(() =>
          validateSigningCaveats({ ...valid, allowedAudiences: [witness] }, { witnessOrigins: customList }),
        ).toThrow(SigningValidationError);
      }
    }
    expect(() =>
      assertValidSigningAudience("https://custom-witness.example", ["https://custom-witness.example"]),
    ).toThrow(SigningValidationError);

    // Non-443 ports, *.credentials.org subdomains, non-canonical variants, and non-canonical custom witnessOrigins
    for (const witnessVariant of [
      "https://witness.credentials.org:8443",
      "https://evil.credentials.org",
      "http://witness.credentials.org/",
      "HTTPS://WITNESS.CREDENTIALS.ORG:443",
      "did:web:witness.credentials.org",
    ]) {
      expect(() => assertValidSigningAudience(witnessVariant)).toThrow(SigningValidationError);
      try {
        assertValidSigningAudience(witnessVariant);
      } catch (err) {
        expect((err as SigningValidationError).code).toBe("WITNESS_AUDIENCE_FORBIDDEN");
      }
    }

    const nonCanonicalWitnessOrigins = [
      "https://custom-witness.example/",
      "HTTPS://UPPER-WITNESS.EXAMPLE:443/v1",
      "http://local-witness.example:8080/path",
    ];
    expect(assertValidSigningAudience(AUDIENCE, nonCanonicalWitnessOrigins)).toBe(AUDIENCE);
    expect(() =>
      assertValidSigningAudience("https://custom-witness.example:8443", nonCanonicalWitnessOrigins),
    ).toThrow(SigningValidationError);
    expect(() =>
      assertValidSigningAudience("https://upper-witness.example", nonCanonicalWitnessOrigins),
    ).toThrow(SigningValidationError);
    expect(
      assertValidWitnessAudience("https://custom-witness.example", ["https://custom-witness.example/"]),
    ).toBe("https://custom-witness.example");
    expect(
      assertValidWitnessAudience("https://upper-witness.example", ["HTTPS://UPPER-WITNESS.EXAMPLE:443/v1"]),
    ).toBe("https://upper-witness.example");

    for (const witness of [...DEFAULT_WITNESS_ORIGINS, "https://custom-witness.example"]) {
      expect(assertValidWitnessAudience(witness, ["https://custom-witness.example"])).toBe(witness);
    }
    expect(() => assertValidWitnessAudience(AUDIENCE, ["https://custom-witness.example"])).toThrow(
      SigningValidationError,
    );
    expect(() => assertValidWitnessAudience("https://witness.credentials.org/v1")).toThrow(
      SigningValidationError,
    );
  });

  it("enforces mandatory non-empty caveats and Principle #22 clamping", () => {
    const valid: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };
    expect(validateSigningCaveats(valid).allowedDisclosures).toEqual(["/emailDomain"]);

    expect(() => validateSigningCaveats({ ...valid, allowedDisclosures: [] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedDisclosures: ["/*"] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedAudiences: [] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedAudiences: ["https://forum.example.com:443"] })).toThrow(
      SigningValidationError,
    );
    expect(() => validateSigningCaveats({ ...valid, maxTtlSeconds: 0 })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, maxInvocations: 0 })).toThrow(SigningValidationError);

    const clamped = clampSigningCaveats(
      { ...valid, maxTtlSeconds: 3600, maxInvocations: 500 },
      { maxTtlSeconds: 600, maxInvocations: 25, credentialExpiresAtSeconds: 10_180, nowSeconds: 10_000 },
    );
    expect(clamped.maxTtlSeconds).toBe(180);
    expect(clamped.maxInvocations).toBe(25);

    expect(() =>
      clampSigningCaveats(valid, {
        maxTtlSeconds: 600,
        maxInvocations: 25,
        credentialExpiresAtSeconds: 10_000,
        nowSeconds: 10_000,
      }),
    ).toThrow(SigningValidationError);
  });

  it("clamps re-bind exp DOWN and buckets iat without crossing issuer notBefore", () => {
    const now = 1_760_001_234;
    const sourceExp = 1_760_090_500;
    const clamped = clampRebindExpiryDown({
      sourceExp,
      requestedExp: sourceExp + 86_400,
      nowSeconds: now,
      bucketSeconds: 3600,
    });
    expect(clamped).toBe(Math.floor(sourceExp / 3600) * 3600);
    expect(clamped).toBeLessThanOrEqual(sourceExp);

    expect(() => clampRebindExpiryDown({ sourceExp: now, nowSeconds: now })).toThrow(SigningValidationError);
    expect(() => clampRebindExpiryDown({ sourceExp: now + 60, nowSeconds: now, bucketSeconds: 3600 })).toThrow(
      SigningValidationError,
    );

    const nbf = 1_760_001_000;
    expect(bucketRebindIssuedAt({ nowSeconds: 1_760_001_500, issuerNotBeforeSeconds: nbf, bucketSeconds: 3600 })).toBe(
      nbf,
    );
    expect(bucketRebindIssuedAt({ nowSeconds: 1_760_004_500, issuerNotBeforeSeconds: nbf, bucketSeconds: 3600 })).toBe(
      1_760_004_000,
    );
  });
});

describe("symmetric witness re-bind contract, same-owner checks, response verification, and batch renewal", () => {
  it("builds and validates symmetric credential re-bind requests, responses, same-hour timestamps, and batch renewal", () => {
    const issuedBucket = 1_767_229_200; // 2026-01-01T01:00:00Z
    const originalVerifiedSameHour = issuedBucket + 600; // +10 min inside same hour
    const now = issuedBucket + 900; // +15 min
    const sourceExp = issuedBucket + 100 * 3600;

    const rootSdJwt = makeSignedSdJwt({
      profile: EMAIL_HELD_PROFILE_ID,
      sub: OWNER,
      iat: issuedBucket - 3600,
      exp: sourceExp,
      claims: [
        ["email", "alice@tinycloud.xyz"],
        ["emailDomain", "tinycloud.xyz"],
      ],
    });
    const rootHash = computeRebindCredentialHash(rootSdJwt);

    // Challenge request & response
    const challengeReq = buildWitnessRebindChallengeRequest({
      sourceCredential: rootSdJwt,
      targetDid: KEY_DID,
      ownerRootDid: OWNER,
    });
    expect(challengeReq).toEqual({
      sourceCredentialHash: rootHash,
      targetDid: KEY_DID,
      ownerRootDid: OWNER,
    });
    const challengeRes = validateWitnessRebindChallengeResponse(
      {
        type: REBIND_CHALLENGE_TYPE,
        nonce: CHALLENGE_HEX_NONCE,
        audience: REBIND_AUDIENCE,
        sourceCredentialHash: rootHash,
        targetDid: KEY_DID,
        ownerRootDid: OWNER,
        expiresAt: isoUtc(now + 300),
      },
      {
        sourceCredentialHash: rootHash,
        targetDid: KEY_DID,
        ownerRootDid: OWNER,
        nowSeconds: now,
      },
    );
    expect(challengeRes.expiresAtSeconds).toBe(now + 300);

    // did:pkh -> did:key request
    const ownerApprovalPayload: RebindOwnerApprovalPayload = {
      type: REBIND_OWNER_APPROVAL_TYPE,
      audience: REBIND_AUDIENCE,
      ownerRootDid: OWNER,
      sourceDid: OWNER,
      sourceCredentialHash: rootHash,
      allowedTargetDids: [KEY_DID],
      issuedAt: now - 10,
      expiresAt: now + 300,
    };
    const pkhToKeyReq = buildWitnessRebindRequest({
      nonce: CHALLENGE_HEX_NONCE,
      audience: REBIND_AUDIENCE,
      sourceCredential: rootSdJwt,
      targetDid: KEY_DID,
      ownerRootDid: OWNER,
      nowSeconds: now,
      ownerApproval: {
        payload: ownerApprovalPayload,
        alg: "EIP191",
        signature: personalSign(buildRebindOwnerApprovalSigningInput(ownerApprovalPayload)),
      },
      sourceProof: {
        proofType: REBIND_SOURCE_PROOF_TYPE,
        alg: "EIP191",
        signature: personalSign(
          buildRebindSourceProofSigningInput({
            type: REBIND_SOURCE_PROOF_TYPE,
            audience: REBIND_AUDIENCE,
            nonce: CHALLENGE_HEX_NONCE,
            ownerRootDid: OWNER,
            sourceCredentialHash: rootHash,
            sourceDid: OWNER,
            sourceProfile: EMAIL_HELD_PROFILE_ID,
            targetDid: KEY_DID,
            targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          }),
        ),
      },
      targetProof: {
        proofType: REBIND_TARGET_POP_TYPE,
        alg: "EdDSA",
        signature: ed25519SignB64u(
          buildRebindTargetPopSigningInput({
            type: REBIND_TARGET_POP_TYPE,
            audience: REBIND_AUDIENCE,
            nonce: CHALLENGE_HEX_NONCE,
            ownerRootDid: OWNER,
            sourceCredentialHash: rootHash,
            targetDid: KEY_DID,
            targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          }),
          KEY_SEED,
        ),
      },
    });
    expect(pkhToKeyReq.targetDid).toBe(KEY_DID);

    // Response with same-hour originalVerifiedAt (> issuedAt, <= nowSeconds) is ACCEPTED
    const childSdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      iat: issuedBucket,
      exp: sourceExp,
      claims: [
        ["email", "alice@tinycloud.xyz"],
        ["emailDomain", "tinycloud.xyz"],
      ],
    });
    const childDigest = computeRebindCredentialHash(childSdJwt);
    const validResponse = {
      type: REBIND_RESULT_TYPE,
      format: "vc+sd-jwt",
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      profileVersion: 1,
      issuer: ISSUER_DID,
      issuerKid: ISSUER_KID,
      subject: KEY_DID,
      holderBinding: {
        did: KEY_DID,
        signingDomain: KEY_BINDING_DOMAIN,
      },
      validity: {
        issuedAt: isoUtc(issuedBucket),
        expiresAt: isoUtc(sourceExp),
        originalVerifiedAt: isoUtc(originalVerifiedSameHour),
      },
      credential: childSdJwt,
      credentialDigest: childDigest,
    };
    const expectedOpts = {
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      targetDid: KEY_DID,
      sourceExp,
      nowSeconds: now,
      issuerNotBeforeSeconds: issuedBucket - 86_400,
      issuerKey: {
        issuerDid: ISSUER_DID,
        issuerKid: ISSUER_KID,
        publicKey: ISSUER_PUB,
        notBeforeSeconds: issuedBucket - 86_400,
      },
    } as const;
    const verifiedRes = validateWitnessRebindResponse(validResponse, expectedOpts);
    expect(verifiedRes.originalVerifiedAtSeconds).toBe(originalVerifiedSameHour);
    expect(verifiedRes.holderJwk).toEqual(KEY_JWK);

    // did:key -> did:pkh same-owner request succeeds when targetDid === ownerRootDid
    const childHash = computeRebindCredentialHash(childSdJwt);
    const backApprovalPayload: RebindOwnerApprovalPayload = {
      type: REBIND_OWNER_APPROVAL_TYPE,
      audience: REBIND_AUDIENCE,
      ownerRootDid: OWNER,
      sourceDid: KEY_DID,
      sourceCredentialHash: childHash,
      allowedTargetDids: [OWNER],
      issuedAt: now - 10,
      expiresAt: now + 300,
    };
    const keyToPkhReq = buildWitnessRebindRequest({
      nonce: CHALLENGE_HEX_NONCE_2,
      sourceCredential: childSdJwt,
      targetDid: OWNER,
      ownerRootDid: OWNER,
      nowSeconds: now,
      ownerApproval: {
        payload: backApprovalPayload,
        alg: "EIP191",
        signature: personalSign(buildRebindOwnerApprovalSigningInput(backApprovalPayload)),
      },
      sourceProof: {
        proofType: REBIND_SOURCE_PROOF_TYPE,
        alg: "EdDSA",
        signature: ed25519SignB64u(
          buildRebindSourceProofSigningInput({
            type: REBIND_SOURCE_PROOF_TYPE,
            audience: REBIND_AUDIENCE,
            nonce: CHALLENGE_HEX_NONCE_2,
            ownerRootDid: OWNER,
            sourceCredentialHash: childHash,
            sourceDid: KEY_DID,
            sourceProfile: EMAIL_KEY_HELD_PROFILE_ID,
            targetDid: OWNER,
            targetProfile: EMAIL_HELD_PROFILE_ID,
          }),
          KEY_SEED,
        ),
      },
      targetProof: {
        proofType: REBIND_TARGET_POP_TYPE,
        alg: "EIP191",
        signature: personalSign(
          buildRebindTargetPopSigningInput({
            type: REBIND_TARGET_POP_TYPE,
            audience: REBIND_AUDIENCE,
            nonce: CHALLENGE_HEX_NONCE_2,
            ownerRootDid: OWNER,
            sourceCredentialHash: childHash,
            targetDid: OWNER,
            targetProfile: EMAIL_HELD_PROFILE_ID,
          }),
        ),
      },
    });
    expect(keyToPkhReq.targetDid).toBe(OWNER);

    // Same-owner check refuses did:key -> did:pkh when targetDid !== ownerRootDid
    expect(() =>
      buildWitnessRebindChallengeRequest({
        sourceCredentialHash: childHash,
        targetDid: OTHER_OWNER,
        ownerRootDid: OWNER,
      }),
    ).toThrow(SigningValidationError);
    expect(() =>
      buildWitnessRebindRequest({
        ...keyToPkhReq,
        targetDid: OTHER_OWNER,
        nowSeconds: now,
      }),
    ).toThrow(SigningValidationError);

    // Batch renewal requires { nowSeconds, audience } and enforces exact targets & target PoP
    const batchApprovalPayload: RebindOwnerApprovalPayload = {
      type: REBIND_OWNER_APPROVAL_TYPE,
      audience: REBIND_AUDIENCE,
      ownerRootDid: OWNER,
      sourceDid: OWNER,
      sourceCredentialHash: rootHash,
      allowedTargetDids: [KEY_DID, KEY_DID_2],
      issuedAt: now - 5,
      expiresAt: now + 300,
    };
    const batch = validateRebindBatchRenewalRequest(
      {
        schema: REBIND_BATCH_APPROVAL_SCHEMA,
        audience: REBIND_AUDIENCE,
        ownerRootDid: OWNER,
        rootCredentialHash: rootHash,
        rootExp: sourceExp,
        requestedExp: sourceExp,
        targets: [
          {
            appAlias: "app_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            keyPath: "apps/forum",
            targetDid: KEY_DID,
            targetJwk: KEY_JWK,
            challengeNonce: CHALLENGE_HEX_NONCE,
            targetProof: {
              proofType: REBIND_TARGET_POP_TYPE,
              alg: "EdDSA",
              signature: ed25519SignB64u(
                buildRebindTargetPopSigningInput({
                  type: REBIND_TARGET_POP_TYPE,
                  audience: REBIND_AUDIENCE,
                  nonce: CHALLENGE_HEX_NONCE,
                  ownerRootDid: OWNER,
                  sourceCredentialHash: rootHash,
                  targetDid: KEY_DID,
                  targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
                }),
                KEY_SEED,
              ),
            },
          },
          {
            appAlias: "app_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            keyPath: "apps/notes",
            targetDid: KEY_DID_2,
            targetJwk: KEY_JWK_2,
            challengeNonce: CHALLENGE_HEX_NONCE_2,
            targetProof: {
              proofType: REBIND_TARGET_POP_TYPE,
              alg: "EdDSA",
              signature: ed25519SignB64u(
                buildRebindTargetPopSigningInput({
                  type: REBIND_TARGET_POP_TYPE,
                  audience: REBIND_AUDIENCE,
                  nonce: CHALLENGE_HEX_NONCE_2,
                  ownerRootDid: OWNER,
                  sourceCredentialHash: rootHash,
                  targetDid: KEY_DID_2,
                  targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
                }),
                KEY_SEED_2,
              ),
            },
          },
        ],
        ownerApproval: {
          payload: batchApprovalPayload,
          alg: "EIP191",
          signature: personalSign(buildRebindOwnerApprovalSigningInput(batchApprovalPayload)),
        },
      },
      { nowSeconds: now, audience: REBIND_AUDIENCE },
    );
    expect(batch.targets).toHaveLength(2);
  });

  it("refuses unverified responses, tampered SD-JWT claims, and out-of-bounds timestamps", () => {
    const issuedBucket = 1_767_229_200;
    const now = issuedBucket + 900;
    const sourceExp = issuedBucket + 100 * 3600;
    const childSdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      iat: issuedBucket,
      exp: sourceExp,
      claims: [
        ["email", "alice@tinycloud.xyz"],
        ["emailDomain", "tinycloud.xyz"],
      ],
    });
    const baseResponse = {
      type: REBIND_RESULT_TYPE,
      format: "vc+sd-jwt",
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      profileVersion: 1,
      issuer: ISSUER_DID,
      issuerKid: ISSUER_KID,
      subject: KEY_DID,
      holderBinding: { did: KEY_DID, signingDomain: KEY_BINDING_DOMAIN },
      validity: {
        issuedAt: isoUtc(issuedBucket),
        expiresAt: isoUtc(sourceExp),
        originalVerifiedAt: isoUtc(issuedBucket - 3600),
      },
      credential: childSdJwt,
      credentialDigest: computeRebindCredentialHash(childSdJwt),
    };
    const expectedBase = {
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      targetDid: KEY_DID,
      sourceExp,
      nowSeconds: now,
      issuerNotBeforeSeconds: issuedBucket - 86_400,
    };

    // Fail closed when neither verifyCredential nor issuerKey is supplied
    expect(() => validateWitnessRebindResponse(baseResponse, expectedBase)).toThrow(SigningValidationError);

    const withIssuer = {
      ...expectedBase,
      issuerKey: {
        issuerDid: ISSUER_DID,
        issuerKid: ISSUER_KID,
        publicKey: ISSUER_PUB,
        notBeforeSeconds: issuedBucket - 86_400,
      },
    };

    // Tampered SD-JWT signature refused
    const [jwt, ...rest] = childSdJwt.split("~");
    const [h, p, s] = jwt!.split(".");
    const badSigJwt = `${h}.${p}.${s!.slice(0, -1)}${s!.endsWith("A") ? "B" : "A"}~${rest.join("~")}`;
    expect(() =>
      validateWitnessRebindResponse(
        { ...baseResponse, credential: badSigJwt, credentialDigest: computeRebindCredentialHash(badSigJwt) },
        withIssuer,
      ),
    ).toThrow(SigningValidationError);

    // Mismatched sub / cnf inside signed credential vs expected targetDid refused
    const wrongKeyCred = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID_2,
      cnfJwk: KEY_JWK_2,
      iat: issuedBucket,
      exp: sourceExp,
      claims: [
        ["email", "alice@tinycloud.xyz"],
        ["emailDomain", "tinycloud.xyz"],
      ],
    });
    expect(() =>
      validateWitnessRebindResponse(
        {
          ...baseResponse,
          credential: wrongKeyCred,
          credentialDigest: computeRebindCredentialHash(wrongKeyCred),
        },
        withIssuer,
      ),
    ).toThrow(SigningValidationError);

    // Re-bind responses whose expiresAt exceeds sourceExp or whose originalVerifiedAt is out of bounds are refused
    expect(() =>
      validateWitnessRebindResponse(
        {
          ...baseResponse,
          validity: { ...baseResponse.validity, expiresAt: isoUtc(sourceExp + 1) },
        },
        withIssuer,
      ),
    ).toThrow(SigningValidationError);
    expect(() =>
      validateWitnessRebindResponse(
        {
          ...baseResponse,
          validity: { ...baseResponse.validity, originalVerifiedAt: isoUtc(now + 1) },
        },
        withIssuer,
      ),
    ).toThrow(SigningValidationError);
    expect(() =>
      validateWitnessRebindResponse(
        {
          ...baseResponse,
          validity: { ...baseResponse.validity, originalVerifiedAt: isoUtc(issuedBucket + 3601) },
        },
        { ...withIssuer, nowSeconds: issuedBucket + 4000 },
      ),
    ).toThrow(SigningValidationError);
  });

  it("enforces fail-closed #312 limits on batch renewal requests", () => {
    const now = 1_767_230_100;
    const sourceExp = now + 100_000;
    const rootHash = "teIIJmg3tFRgKToia_fJLzwqFSoci2nEan512DQuXBs";

    const makeTarget = (idx: number, seed: Uint8Array, did: string, jwk: typeof KEY_JWK, nonce: string) => ({
      appAlias: `app_${String(idx).padStart(32, "a")}`,
      keyPath: `apps/app-${idx}`,
      targetDid: did,
      targetJwk: jwk,
      challengeNonce: nonce,
      targetProof: {
        proofType: REBIND_TARGET_POP_TYPE,
        alg: "EdDSA" as const,
        signature: ed25519SignB64u(
          buildRebindTargetPopSigningInput({
            type: REBIND_TARGET_POP_TYPE,
            audience: REBIND_AUDIENCE,
            nonce,
            ownerRootDid: OWNER,
            sourceCredentialHash: rootHash,
            targetDid: did,
            targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          }),
          seed,
        ),
      },
    });

    const baseApprovalPayload: RebindOwnerApprovalPayload = {
      type: REBIND_OWNER_APPROVAL_TYPE,
      audience: REBIND_AUDIENCE,
      ownerRootDid: OWNER,
      sourceDid: OWNER,
      sourceCredentialHash: rootHash,
      allowedTargetDids: [KEY_DID],
      issuedAt: now - 5,
      expiresAt: now + 300,
    };

    const makeBatch = (over: {
      audience?: string;
      approvalPayload?: RebindOwnerApprovalPayload;
      targets?: ReturnType<typeof makeTarget>[];
      ownerRootDid?: string;
    }) => {
      const payload = over.approvalPayload ?? baseApprovalPayload;
      return {
        schema: REBIND_BATCH_APPROVAL_SCHEMA,
        audience: over.audience ?? REBIND_AUDIENCE,
        ownerRootDid: over.ownerRootDid ?? OWNER,
        rootCredentialHash: rootHash,
        rootExp: sourceExp,
        requestedExp: sourceExp,
        targets: over.targets ?? [makeTarget(1, KEY_SEED, KEY_DID, KEY_JWK, CHALLENGE_HEX_NONCE)],
        ownerApproval: {
          payload,
          alg: "EIP191" as const,
          signature: personalSign(buildRebindOwnerApprovalSigningInput(payload)),
        },
      };
    };

    // Extra unrequested target in allowedTargetDids refused (exact match required)
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          approvalPayload: { ...baseApprovalPayload, allowedTargetDids: [KEY_DID, KEY_DID_2] },
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);

    // TTL > 900s refused
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          approvalPayload: { ...baseApprovalPayload, issuedAt: now, expiresAt: now + 901 },
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);

    // Future skew > +60s refused
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          approvalPayload: { ...baseApprovalPayload, issuedAt: now + 61, expiresAt: now + 361 },
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);

    // Non-chain-1 ownerRootDid refused
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          ownerRootDid: "did:pkh:eip155:10:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);

    // > 32 targets refused
    const tooManyTargets = Array.from({ length: 33 }, (_, i) => {
      const seed = Uint8Array.from({ length: 32 }, (__, j) => ((i + 1) * 7 + j) & 0xff);
      const pub = ed25519.getPublicKey(seed);
      const nonce = `${i.toString(16).padStart(2, "0")}${CHALLENGE_HEX_NONCE.slice(2)}`;
      return makeTarget(i, seed, signingDidKeyFromPublicKey(pub), signingJwkFromPublicKey(pub), nonce);
    });
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          targets: tooManyTargets,
          approvalPayload: {
            ...baseApprovalPayload,
            allowedTargetDids: tooManyTargets.map((t) => t.targetDid),
          },
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);

    // Wrong audience passed to validator fails target PoP and approval checks
    expect(() =>
      validateRebindBatchRenewalRequest(makeBatch({}), {
        nowSeconds: now,
        audience: "https://other.credentials.org",
      }),
    ).toThrow(SigningValidationError);

    // Mismatched or missing raw.audience or unexpected keys on raw / targets[] are refused
    const { audience: _omitted, ...missingAudienceBatch } = makeBatch({});
    expect(() =>
      validateRebindBatchRenewalRequest(missingAudienceBatch, {
        nowSeconds: now,
        audience: REBIND_AUDIENCE,
      }),
    ).toThrow(SigningValidationError);
    expect(() =>
      validateRebindBatchRenewalRequest(makeBatch({ audience: "https://wrong.credentials.org" }), {
        nowSeconds: now,
        audience: REBIND_AUDIENCE,
      }),
    ).toThrow(SigningValidationError);
    expect(() =>
      validateRebindBatchRenewalRequest({ ...makeBatch({}), unexpectedField: true }, {
        nowSeconds: now,
        audience: REBIND_AUDIENCE,
      }),
    ).toThrow(SigningValidationError);
    expect(() =>
      validateRebindBatchRenewalRequest(
        makeBatch({
          targets: [{ ...makeTarget(1, KEY_SEED, KEY_DID, KEY_JWK, CHALLENGE_HEX_NONCE), extraKey: 1 } as never],
        }),
        { nowSeconds: now, audience: REBIND_AUDIENCE },
      ),
    ).toThrow(SigningValidationError);
  });
});

describe("SigningKeyClient (tinycloud.signing/*)", () => {
  interface Recorded {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  }

  function makeHarness(handler: (req: Recorded) => Response, witnessOrigins?: readonly string[]) {
    const requests: Recorded[] = [];
    const invocations: SigningKeyInvocationInput[] = [];
    const config: SigningKeyClientConfig = {
      host: HOST,
      crypto: cryptoImpl,
      defaultOwnerDid: () => OWNER,
      ...(witnessOrigins !== undefined ? { witnessOrigins } : {}),
      fetch: (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const rec: Recorded = {
          method: init?.method ?? "GET",
          url: String(input),
          headers: (init?.headers as Record<string, string>) ?? {},
          ...(typeof init?.body === "string" ? { body: init.body } : {}),
        };
        requests.push(rec);
        return handler(rec);
      }) as unknown as typeof fetch,
      signInvocation: async (inv) => {
        invocations.push(inv);
        return { authorization: `Bearer ucan_${invocations.length}`, invocationCid: `bafk${invocations.length}` };
      },
    };
    return { client: new SigningKeyClient(config), requests, invocations };
  }

  const descriptorPayload = (over: Record<string, unknown> = {}) => ({
    ownerDid: OWNER,
    keyPath: PATH,
    purpose: SIGNING_KEY_PURPOSE,
    alg: "EdDSA",
    holderDid: KEY_DID,
    jwk: KEY_JWK,
    keyVersion: 1,
    state: "active",
    deletable: true,
    ...over,
  });

  it("gates on /info signing-keys-v1 and refuses unsupported nodes before sending key calls", async () => {
    let supported = false;
    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: supported ? [SIGNING_FEATURE] : ["kv"] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify(descriptorPayload()), { status: 200 });
    });

    await expect(h.client.createKey(PATH)).rejects.toMatchObject({ code: "SIGNING_KEYS_UNSUPPORTED" });
    expect(h.requests).toHaveLength(1);
    expect(h.invocations).toHaveLength(0);

    // Unsupported is not cached: retry sees upgraded node
    supported = true;
    const created = await h.client.createKey(PATH);
    expect(created.holderDid).toBe(KEY_DID);
    expect(h.invocations).toHaveLength(1);
    expect(h.invocations[0]!.action).toBe(SIGNING_KEY_CREATE_ABILITY);
    expect(h.invocations[0]!.resource).toBe(KEY_URN);
  });

  it("exercises createKey, describeKey, signKbJwt (with Ed25519 verification), blockKey, unblockKey, and deleteKey", async () => {
    const domainOnlySdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      claims: [["emailDomain", "tinycloud.xyz"]],
    });
    const expectedSdHash = encodeBase64UrlBytes(sha256(utf8Encode(domainOnlySdJwt)));
    const kbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, sdHash: expectedSdHash });

    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/keys`) {
        return new Response(JSON.stringify(descriptorPayload({ appAlias: "app_0123456789abcdef0123456789abcdef" })), {
          status: 201,
        });
      }
      if (req.method === "GET" && req.url === `${HOST}/signing/keys/${OWNER}/credentials/${PATH}`) {
        return new Response("key_not_found: missing", { status: 404 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/sign/kb-jwt`) {
        const parsedBody = JSON.parse(req.body ?? "{}") as Record<string, unknown>;
        expect("iat" in parsedBody).toBe(false);
        expect(parsedBody.ttlSecs).toBe(120);
        return new Response(
          JSON.stringify({
            presentation: `${domainOnlySdJwt}${kbJwt}`,
            kbJwt,
            holderDid: KEY_DID,
            sdHash: expectedSdHash,
            keyVersion: 1,
            issuedAt: 1_760_000_000,
            expiresAt: 1_760_000_120,
          }),
          { status: 200 },
        );
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/key-actions/block`) {
        return new Response(JSON.stringify(descriptorPayload({ state: "blocked" })), { status: 200 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/key-actions/unblock`) {
        return new Response(JSON.stringify(descriptorPayload({ state: "active" })), { status: 200 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/key-actions/delete`) {
        return new Response(
          JSON.stringify({
            deleted: true,
            ownerDid: OWNER,
            keyPath: PATH,
            holderDid: KEY_DID,
            deletedAt: "2026-10-20T00:00:00Z",
            ledgerSeq: 7,
          }),
          { status: 200 },
        );
      }
      return new Response("unexpected route", { status: 500 });
    });

    const created = await h.client.createKey(PATH, { appAlias: "app_0123456789abcdef0123456789abcdef" });
    expect(created.appAlias).toBe("app_0123456789abcdef0123456789abcdef");

    expect(await h.client.describeKey(PATH)).toBeNull();

    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };
    const signed = await h.client.signKbJwt(PATH, {
      aud: AUDIENCE,
      nonce: NONCE,
      sdJwtWithoutKb: domainOnlySdJwt,
      caveats,
      ttlSecs: 120,
    });
    expect(signed.presentation).toBe(`${domainOnlySdJwt}${kbJwt}`);
    expect(signed.kbJwt).toBe(kbJwt);
    expect(signed.sdHash).toBe(expectedSdHash);
    expect(signed.expiresAt).toBe(1_760_000_120);

    const blocked = await h.client.blockKey(PATH);
    expect(blocked.state).toBe("blocked");
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_BLOCK_ABILITY);
    expect(h.invocations.at(-1)!.directOwnerOnly).toBeUndefined();

    const unblocked = await h.client.unblockKey(PATH);
    expect(unblocked.state).toBe("active");
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_UNBLOCK_ABILITY);
    expect(h.invocations.at(-1)!.directOwnerOnly).toBe(true);

    const deleted = await h.client.deleteKey(PATH);
    expect(deleted.deleted).toBe(true);
    expect(deleted.ledgerSeq).toBe(7);
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_DELETE_ABILITY);
    expect(h.invocations.at(-1)!.directOwnerOnly).toBe(true);

    // Check fact builders
    expect(
      buildSigningKeyAdminFacts({
        crypto: cryptoImpl,
        targetNode: NODE_DID,
        keyResource: KEY_URN,
        action: SIGNING_KEY_CREATE_ABILITY,
        body: {},
      }).ownerDid,
    ).toBe(OWNER);
    expect(
      buildSigningKbJwtFacts({
        crypto: cryptoImpl,
        targetNode: NODE_DID,
        keyResource: KEY_URN,
        aud: AUDIENCE,
        sdHash: expectedSdHash,
        body: {},
      }).purpose,
    ).toBe(SIGNING_KEY_PURPOSE);
    expect(
      buildSigningKeyDeleteFacts({
        crypto: cryptoImpl,
        targetNode: NODE_DID,
        keyResource: KEY_URN,
        nonce: NONCE,
        body: {},
      }).nonce,
    ).toBe(NONCE);
  });

  it("refuses default and custom witness audiences, unapproved disclosures, and malformed SD-JWTs before network calls", async () => {
    const h = makeHarness(
      () => {
        throw new Error("should not call fetch");
      },
      ["https://custom-witness.example"],
    );

    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };

    const validSdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      claims: [["emailDomain", "tinycloud.xyz"]],
    });

    // All default witness origins (including witness.credentials.org) remain blocked even when custom witnessOrigins provided
    for (const witness of [...DEFAULT_WITNESS_ORIGINS, "https://custom-witness.example"]) {
      await expect(
        h.client.signKbJwt(PATH, {
          aud: witness,
          nonce: NONCE,
          sdJwtWithoutKb: validSdJwt,
          caveats,
        }),
      ).rejects.toMatchObject({ code: "WITNESS_AUDIENCE_FORBIDDEN" });
    }

    // Unapproved /email disclosure rejected before any network call
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: makeSignedSdJwt({
          profile: EMAIL_KEY_HELD_PROFILE_ID,
          sub: KEY_DID,
          claims: [
            ["email", "alice@tinycloud.xyz"],
            ["emailDomain", "tinycloud.xyz"],
          ],
        }),
        caveats,
      }),
    ).rejects.toMatchObject({ code: "CAVEAT_VIOLATION" });

    // Non-3-segment or empty-segment issuer JWT rejected before any network call
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: "onlytwo.segments~",
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: "a..c~",
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    expect(h.requests).toHaveLength(0);
    expect(h.invocations).toHaveLength(0);
  });

  it("verifies returned kbJwt signature, claims, and holderDid === cnf in signKbJwt", async () => {
    const domainOnlySdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      claims: [["emailDomain", "tinycloud.xyz"]],
    });
    const expectedSdHash = encodeBase64UrlBytes(sha256(utf8Encode(domainOnlySdJwt)));
    let nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, sdHash: expectedSdHash });
    let nextHolderDid = KEY_DID;
    let nextExpiresAt: number | undefined = 1_760_000_300;

    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          presentation: `${domainOnlySdJwt}${nextKbJwt}`,
          kbJwt: nextKbJwt,
          holderDid: nextHolderDid,
          sdHash: expectedSdHash,
          keyVersion: 1,
          issuedAt: 1_760_000_000,
          ...(nextExpiresAt !== undefined ? { expiresAt: nextExpiresAt } : {}),
        }),
        { status: 200 },
      );
    });

    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };

    // Wrong signing key (signature fails Ed25519 verification against cnf.jwk)
    nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, sdHash: expectedSdHash, seed: KEY_SEED_2 });
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Wrong audience inside kbJwt payload
    nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, aud: "https://other.example.com" });
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Wrong typ inside kbJwt header
    nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, typ: "jwt" });
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // holderDid mismatch vs credential cnf.jwk
    nextHolderDid = KEY_DID_2;
    nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, seed: KEY_SEED_2 });
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Invalid expiresAt (<= issuedAt or > issuedAt + effectiveTtlSecs)
    nextHolderDid = KEY_DID;
    nextKbJwt = signKbJwtToken({ sdJwtWithoutKb: domainOnlySdJwt, sdHash: expectedSdHash });
    nextExpiresAt = 1_760_000_000;
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    nextExpiresAt = 1_760_000_301;
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Additive response omitting expiresAt still succeeds and never sends iat
    nextExpiresAt = undefined;
    const withoutExp = await h.client.signKbJwt(PATH, {
      aud: AUDIENCE,
      nonce: NONCE,
      sdJwtWithoutKb: domainOnlySdJwt,
      caveats,
    });
    expect(withoutExp.expiresAt).toBeUndefined();
    const sentBody = JSON.parse(h.requests.at(-1)!.body!) as Record<string, unknown>;
    expect("iat" in sentBody).toBe(false);
    expect("ttlSecs" in sentBody).toBe(false);
  });

  it("validates ttlSecs on signKbJwt and never includes iat in request bodies", async () => {
    const domainOnlySdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      claims: [["emailDomain", "tinycloud.xyz"]],
    });
    const h = makeHarness(() => {
      throw new Error("should not call fetch");
    });
    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 120,
      maxInvocations: 10,
    };

    for (const badTtl of [0, -1, 1.5, Number.NaN]) {
      await expect(
        h.client.signKbJwt(PATH, {
          aud: AUDIENCE,
          nonce: NONCE,
          sdJwtWithoutKb: domainOnlySdJwt,
          caveats,
          ttlSecs: badTtl,
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
        ttlSecs: 121,
      }),
    ).rejects.toMatchObject({ code: "CAVEAT_VIOLATION" });
    expect(h.requests).toHaveLength(0);
  });

  it("signs and verifies rebind-target-pop/v1 and rebind-source-proof/v1 proofs with exact node auth contracts", async () => {
    const goldenSeed = new Uint8Array(32).fill(0x15);
    const goldenDid = signingDidKeyFromPublicKey(ed25519.getPublicKey(goldenSeed));
    expect(goldenDid).toBe("did:key:z6MktojHN9D8obak7C9wjpTzCRrdE5zC6cxt5ANUFnQskgbs");

    const sourceHash = "teIIJmg3tFRgKToia_fJLzwqFSoci2nEan512DQuXBs";
    const witnessAudience = "https://witness.credentials.org";
    const windowSpec: SigningRebindWindow = {
      sourceIat: 1_764_900_000,
      sourceExp: 1_767_593_234,
      originalVerifiedAt: 1_764_950_000,
      issuerNotBeforeMs: 1_764_800_000_000,
    };

    const targetPopSigningInput = buildRebindTargetPopSigningInput({
      type: REBIND_TARGET_POP_TYPE,
      audience: witnessAudience,
      nonce: CHALLENGE_HEX_NONCE,
      ownerRootDid: OWNER,
      sourceCredentialHash: sourceHash,
      targetDid: goldenDid,
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
    });
    const goldenSig = ed25519SignB64u(targetPopSigningInput, goldenSeed);
    expect(goldenSig).toBe(
      "8cw7yZ2kYiwVTDFHWbhrct8g0MowuT-RUlgIlrbKSR7chf5J6kFcnkx4CEJzicnC8p5sjRrgfa3InE5lnoG5Cw",
    );

    const sourceKeyProof = ed25519SignB64u(
      buildRebindSourceProofSigningInput({
        type: REBIND_SOURCE_PROOF_TYPE,
        audience: "https://custom-witness.example",
        nonce: CHALLENGE_HEX_NONCE,
        ownerRootDid: OWNER,
        sourceCredentialHash: sourceHash,
        sourceDid: KEY_DID,
        sourceProfile: EMAIL_KEY_HELD_PROFILE_ID,
        targetDid: KEY_DID_2,
        targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      }),
      KEY_SEED,
    );
    const sourcePkhProof = ed25519SignB64u(
      buildRebindSourceProofSigningInput({
        type: REBIND_SOURCE_PROOF_TYPE,
        audience: witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        ownerRootDid: OWNER,
        sourceCredentialHash: sourceHash,
        sourceDid: KEY_DID,
        sourceProfile: EMAIL_KEY_HELD_PROFILE_ID,
        targetDid: OWNER,
        targetProfile: EMAIL_HELD_PROFILE_ID,
      }),
      KEY_SEED,
    );

    let callIndex = 0;
    const h = makeHarness(
      (req) => {
        if (req.url === `${HOST}/info`) {
          return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
        }
        expect(req.method).toBe("POST");
        expect(req.url).toBe(`${HOST}/signing/key-actions/rebind-proof`);
        callIndex += 1;
        if (callIndex === 1) {
          const parsedBody = JSON.parse(req.body!) as Record<string, unknown>;
          expect(parsedBody).toEqual({
            keyPath: PATH,
            proofType: REBIND_TARGET_POP_TYPE,
            targetDid: goldenDid,
            witnessAudience,
            nonce: CHALLENGE_HEX_NONCE,
            sourceCredentialHash: sourceHash,
            ttlSecs: 120,
            rebindWindow: windowSpec,
          });
          return new Response(
            JSON.stringify({
              proofType: REBIND_TARGET_POP_TYPE,
              alg: "EdDSA",
              signature: goldenSig,
              signerDid: goldenDid,
              targetDid: goldenDid,
              keyVersion: 1,
              expiresAt: 1_765_001_354,
              expectedChildIat: 1_765_000_800,
              expectedChildExp: 1_767_571_200,
            }),
            { status: 200 },
          );
        }
        if (callIndex === 2) {
          return new Response(
            JSON.stringify({
              proofType: REBIND_SOURCE_PROOF_TYPE,
              alg: "EdDSA",
              signature: sourceKeyProof,
              signerDid: KEY_DID,
              targetDid: KEY_DID_2,
              keyVersion: 2,
              expiresAt: 1_765_001_300,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            proofType: REBIND_SOURCE_PROOF_TYPE,
            alg: "EdDSA",
            signature: sourcePkhProof,
            signerDid: KEY_DID,
            targetDid: OWNER,
            keyVersion: 2,
            expiresAt: 1_765_001_300,
          }),
          { status: 200 },
        );
      },
      ["https://custom-witness.example"],
    );

    const targetPop = await h.client.rebindProof(PATH, {
      targetDid: goldenDid,
      witnessAudience,
      nonce: CHALLENGE_HEX_NONCE,
      sourceCredentialHash: sourceHash,
      ttlSecs: 120,
      rebindWindow: windowSpec,
    });
    expect(targetPop).toEqual({
      proofType: REBIND_TARGET_POP_TYPE,
      alg: "EdDSA",
      signature: goldenSig,
      signerDid: goldenDid,
      targetDid: goldenDid,
      keyVersion: 1,
      expiresAt: 1_765_001_354,
      expectedChildIat: 1_765_000_800,
      expectedChildExp: 1_767_571_200,
    });

    // Verify exact UCAN fact & SIWE ReCap formatting passed to signInvocation
    const inv1 = h.invocations[0]!;
    expect(inv1.action).toBe(SIGNING_KEY_CREATE_ABILITY);
    expect(inv1.resource).toBe(KEY_URN);
    expect(inv1.directOwnerOnly).toBe(true);
    expect(inv1.facts).toEqual({
      type: SIGNING_REBIND_FACT_TYPE,
      targetNode: NODE_DID,
      ownerDid: OWNER,
      keyPath: PATH,
      proofType: REBIND_TARGET_POP_TYPE,
      targetDid: goldenDid,
      witnessAudience,
      nonce: CHALLENGE_HEX_NONCE,
      sourceCredentialHash: sourceHash,
      ttlSecs: 120,
      rebindWindow: windowSpec,
      bodyHash: canonicalHashHex(cryptoImpl.sha256, JSON.parse(h.requests[1]!.body!)),
    });
    expect((inv1.facts.type as string).startsWith("tinycloud.signing.")).toBe(false);
    expect(inv1.siwe).toBeDefined();
    expect(inv1.siwe!.uri).toBe(`${SIGNING_REBIND_URI_PREFIX}${NODE_DID}`);
    expect(inv1.siwe!.proofs).toEqual([]);
    expect(inv1.siwe!.maxLifetimeSeconds).toBe(MAX_SIGNING_REBIND_TTL_SECONDS);
    expect(inv1.siwe!.statement).toBe(
      `Authorize TinyCloud signing key re-bind ${REBIND_TARGET_POP_TYPE} on ${NODE_DID} at ${KEY_URN} for ${goldenDid} to ${witnessAudience} (nonce ${CHALLENGE_HEX_NONCE}, source ${sourceHash}, ttl 120s).` +
        ` [window ${windowSpec.sourceIat}/${windowSpec.sourceExp}/${windowSpec.originalVerifiedAt}/${windowSpec.issuerNotBeforeMs}/none]` +
        ` I further authorize the stated URI to perform the following actions on my behalf: (1) 'tinycloud.signing': 'key.create' for '${KEY_URN}'.`,
    );
    const recapB64 = inv1.siwe!.recapResource.replace(/^urn:recap:/, "");
    const decodedRecap = JSON.parse(new TextDecoder().decode(decodeBase64UrlBytes(recapB64)!)) as Record<
      string,
      unknown
    >;
    expect(decodedRecap).toEqual({
      att: {
        [KEY_URN]: {
          [SIGNING_KEY_CREATE_ABILITY]: [{}],
        },
      },
      prf: [],
    });

    // SourceProof -> did:key target using custom witness origin, without rebindWindow
    const sourceToKey = await h.client.rebindProof(PATH, {
      proofType: REBIND_SOURCE_PROOF_TYPE,
      targetDid: KEY_DID_2,
      witnessAudience: "https://custom-witness.example",
      nonce: CHALLENGE_HEX_NONCE,
      sourceCredentialHash: sourceHash,
      ttlSecs: 300,
    });
    expect(sourceToKey.signerDid).toBe(KEY_DID);
    expect(sourceToKey.targetDid).toBe(KEY_DID_2);
    expect(sourceToKey.expectedChildIat).toBeUndefined();

    // SourceProof -> same-owner did:pkh target
    const sourceToPkh = await h.client.rebindProof(PATH, {
      proofType: REBIND_SOURCE_PROOF_TYPE,
      targetDid: OWNER,
      witnessAudience,
      nonce: CHALLENGE_HEX_NONCE,
      sourceCredentialHash: sourceHash,
      ttlSecs: 60,
    });
    expect(sourceToPkh.targetDid).toBe(OWNER);

    // Direct auth helper formatting with numeric issuerRetiredAtMs
    const retiredStatement = buildSigningRebindSiweStatement({
      targetNode: NODE_DID,
      keyResource: KEY_URN,
      proofType: REBIND_SOURCE_PROOF_TYPE,
      targetDid: OWNER,
      witnessAudience,
      nonce: CHALLENGE_HEX_NONCE,
      sourceCredentialHash: sourceHash,
      ttlSecs: 60,
      rebindWindow: { ...windowSpec, issuerRetiredAtMs: 1_765_100_000_000 },
    });
    expect(retiredStatement).toContain("[window 1764900000/1767593234/1764950000/1764800000000/1765100000000]");
    expect(buildSigningRebindSiweUri(NODE_DID)).toBe(`${SIGNING_REBIND_URI_PREFIX}${NODE_DID}`);
    expect(buildSigningRebindRecapResource(KEY_URN)).toBe(inv1.siwe!.recapResource);
    expect(
      buildSigningRebindFacts({
        crypto: cryptoImpl,
        targetNode: NODE_DID,
        keyResource: KEY_URN,
        targetDid: goldenDid,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
        body: {},
      }).proofType,
    ).toBe(REBIND_TARGET_POP_TYPE);
    expect(
      buildSigningRebindSiweAuth({
        targetNode: NODE_DID,
        keyResource: KEY_URN,
        targetDid: goldenDid,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }).action,
    ).toBe(SIGNING_KEY_CREATE_ABILITY);
  });

  it("rejects invalid rebindProof inputs and malformed/forged rebind-proof responses", async () => {
    const sourceHash = "teIIJmg3tFRgKToia_fJLzwqFSoci2nEan512DQuXBs";
    const witnessAudience = "https://witness.credentials.org";
    const windowSpec: SigningRebindWindow = {
      sourceIat: 1_764_900_000,
      sourceExp: 1_767_593_234,
      originalVerifiedAt: 1_764_950_000,
      issuerNotBeforeMs: 1_764_800_000_000,
    };

    const validPopSig = ed25519SignB64u(
      buildRebindTargetPopSigningInput({
        type: REBIND_TARGET_POP_TYPE,
        audience: witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        ownerRootDid: OWNER,
        sourceCredentialHash: sourceHash,
        targetDid: KEY_DID,
        targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      }),
      KEY_SEED,
    );

    let nextPayload: Record<string, unknown> = {};
    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      return new Response(JSON.stringify(nextPayload), { status: 200 });
    });

    // Non-witness audience
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience: AUDIENCE,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_AUDIENCE" });

    // Out-of-range ttlSecs
    for (const badTtl of [0, 301, 1.5]) {
      await expect(
        h.client.rebindProof(PATH, {
          targetDid: KEY_DID,
          witnessAudience,
          nonce: CHALLENGE_HEX_NONCE,
          sourceCredentialHash: sourceHash,
          ttlSecs: badTtl,
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }

    // did:pkh rejected for TargetPop; foreign did:pkh rejected with OWNER_REQUIRED for SourceProof
    await expect(
      h.client.rebindProof(PATH, {
        proofType: REBIND_TARGET_POP_TYPE,
        targetDid: OWNER,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      h.client.rebindProof(PATH, {
        proofType: REBIND_SOURCE_PROOF_TYPE,
        targetDid: OTHER_OWNER,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "OWNER_REQUIRED" });

    // Malformed nonce, sourceCredentialHash, and rebindWindow
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: "short-nonce!",
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: "bad-hash",
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
        rebindWindow: { ...windowSpec, sourceExp: windowSpec.sourceIat },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(h.requests).toHaveLength(0);

    // Response checks: JWT signature with dots rejected, forged signature rejected, missing expectedChild* rejected
    nextPayload = {
      proofType: REBIND_TARGET_POP_TYPE,
      alg: "EdDSA",
      signature: "header.payload.sig",
      signerDid: KEY_DID,
      targetDid: KEY_DID,
      keyVersion: 1,
      expiresAt: 1_765_001_300,
    };
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    nextPayload = {
      proofType: REBIND_TARGET_POP_TYPE,
      alg: "EdDSA",
      signature: ed25519SignB64u("wrong-payload", KEY_SEED),
      signerDid: KEY_DID,
      targetDid: KEY_DID,
      keyVersion: 1,
      expiresAt: 1_765_001_300,
    };
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    nextPayload = {
      proofType: REBIND_TARGET_POP_TYPE,
      alg: "EdDSA",
      signature: validPopSig,
      signerDid: KEY_DID_2,
      targetDid: KEY_DID,
      keyVersion: 1,
      expiresAt: 1_765_001_300,
    };
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Missing expectedChildIat/expectedChildExp when rebindWindow was requested
    nextPayload = {
      proofType: REBIND_TARGET_POP_TYPE,
      alg: "EdDSA",
      signature: validPopSig,
      signerDid: KEY_DID,
      targetDid: KEY_DID,
      keyVersion: 1,
      expiresAt: 1_765_001_300,
    };
    await expect(
      h.client.rebindProof(PATH, {
        targetDid: KEY_DID,
        witnessAudience,
        nonce: CHALLENGE_HEX_NONCE,
        sourceCredentialHash: sourceHash,
        ttlSecs: 120,
        rebindWindow: windowSpec,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("maps node plain-text error codes and redacts/bounds error text and enumerable properties", async () => {
    const domainOnlySdJwt = makeSignedSdJwt({
      profile: EMAIL_KEY_HELD_PROFILE_ID,
      sub: KEY_DID,
      claims: [["emailDomain", "tinycloud.xyz"]],
    });
    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      return new Response(
        `key_blocked: key blocked for ${OWNER} (${"x".repeat(300)})`,
        { status: 403 },
      );
    });

    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };

    try {
      await h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: domainOnlySdJwt,
        caveats,
      });
      throw new Error("expected SigningKeyError");
    } catch (error) {
      expect(error).toBeInstanceOf(SigningKeyError);
      const err = error as SigningKeyError;
      expect(err.code).toBe("KEY_BLOCKED");
      expect(err.nodeCode).toBe("key_blocked");
      expect(err.detail).toContain("[redacted-did]");
      expect(err.detail).not.toContain("f39F");
      expect(err.detail!.length).toBeLessThanOrEqual(163);
    }

    // Invalid owner DID never leaks wallet address in message or enumerable error.input
    const badClient = new SigningKeyClient({
      host: HOST,
      crypto: cryptoImpl,
      defaultOwnerDid: () => OWNER.toLowerCase(),
      fetch: (() => {
        throw new Error("should not fetch");
      }) as unknown as typeof fetch,
      signInvocation: async () => ({ authorization: "Bearer x", invocationCid: "bafk" }),
    });
    try {
      await badClient.createKey(PATH);
      throw new Error("expected SigningKeyError");
    } catch (error) {
      const err = error as SigningKeyError;
      expect(err.code).toBe("INVALID_KEY_TARGET");
      expect(err.message).not.toContain("f39f");
      expect(Object.keys(err)).not.toContain("input");
      expect(JSON.stringify(err)).not.toContain("f39f");
    }
  });
});
