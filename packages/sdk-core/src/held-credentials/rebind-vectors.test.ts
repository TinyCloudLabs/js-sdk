import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  EMAIL_HELD_ROW,
  EMAIL_KEY_HELD_PROFILE,
  InMemoryAccountKeyPinStore,
  InMemorySessionNonceStore,
  KB_JWT_MAX_AGE_SECONDS,
  KB_JWT_MAX_FUTURE_SKEW_SECONDS,
  KB_JWT_MAX_PRESENTATION_CHARS,
  KB_JWT_TYP,
  parseIssuerSet,
  sdHash,
  selectDisclosures,
  verifyHeldEmailCredential,
  verifyHeldKeyEmailCredential,
  verifyHeldKeyPresentation,
} from "./index";
import { asciiBytes, bytesToHex, encodeBase64Url, hexToBytes } from "./encoding";
import { computeRebindCredentialHash, validateWitnessRebindResponse } from "@tinycloud/sdk-services/signing";

const VECTOR_URL = new URL("./fixtures/credential-rebind-v1/vectors.json", import.meta.url);
const rawVectorBytes = await Bun.file(VECTOR_URL).bytes();
const vectors = JSON.parse(new TextDecoder().decode(rawVectorBytes));

const enc = (value: unknown) =>
  encodeBase64Url(new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)));

describe("OpenCredentials#312 credential-rebind-v1 held-credential vectors", () => {
  test("matches authoritative vector digest and kb+jwt constants", () => {
    expect(bytesToHex(sha256(rawVectorBytes))).toBe(
      "877e56661d5cbf00d0d7aab15dc84fef327cc6bccbeb15159f0813ae99b88360",
    );
    expect(vectors.constants.kbJwt.alg).toBe("EdDSA");
    expect(vectors.constants.kbJwt.typ).toBe(KB_JWT_TYP);
    expect(vectors.constants.kbJwt.maxAgeSeconds).toBe(KB_JWT_MAX_AGE_SECONDS);
    expect(vectors.constants.kbJwt.maxFutureSkewSeconds).toBe(KB_JWT_MAX_FUTURE_SKEW_SECONDS);
    expect(vectors.constants.kbJwt.maxPresentationChars).toBe(KB_JWT_MAX_PRESENTATION_CHARS);
  });

  test("verifies root source credential, re-bound child credential, response cross-checks, and kb+jwt presentation", async () => {
    const issuerSeed = hexToBytes(vectors.keys.issuerSeedHex, "bad-config");
    const issuerPub = ed25519.getPublicKey(issuerSeed);
    const targetSeed = hexToBytes(vectors.keys.targetEd25519SeedHex, "bad-config");
    const now = new Date(vectors.times.now * 1000);

    const issuerSet = parseIssuerSet(
      {
        format: "tinycloud.credentials-issuers/v1",
        version: 1,
        issuers: [
          {
            issuerDid: vectors.keys.issuerDid,
            kid: vectors.keys.issuerKid,
            alg: "EdDSA",
            publicKey: encodeBase64Url(issuerPub),
            vcts: ["opencredentials.email/v1"],
            profiles: [EMAIL_HELD_ROW.profile, EMAIL_KEY_HELD_PROFILE],
            notBefore: vectors.keys.issuerKeyValidFrom,
            retiredAt: null,
            notAfter: null,
          },
        ],
      },
      { didMethods: { issuer: ["web"] } },
    );

    const verifiedRoot = verifyHeldEmailCredential(vectors.source.credential, {
      now,
      issuerSet,
      acceptedIssuers: [{ issuerDid: vectors.keys.issuerDid, kid: vectors.keys.issuerKid }],
      didMethods: { issuer: ["web"] },
      owner: vectors.keys.ownerDid,
    });
    expect(verifiedRoot.credentialId).toBe(vectors.source.jti);
    expect(verifiedRoot.subject).toBe(vectors.keys.ownerDid);
    expect(verifiedRoot.claims).toEqual({ email: vectors.source.email, emailDomain: "example.com" });
    expect(verifiedRoot.issuedAt).toEqual(new Date(vectors.times.sourceIat * 1000));
    expect(verifiedRoot.expiresAt).toEqual(new Date(vectors.times.sourceExp * 1000));
    expect(sdHash(vectors.source.credential)).toBe(vectors.source.credentialHash);

    // Construct signed child SD-JWT matching vectors.childClaimsWithoutSd
    const discEmail = enc(["salt_child_email", "email", vectors.source.email]);
    const discDomain = enc(["salt_child_domain", "emailDomain", "example.com"]);
    const childHeader = { alg: "EdDSA", typ: "vc+sd-jwt", kid: vectors.keys.issuerKid };
    const childPayload = {
      ...vectors.childClaimsWithoutSd,
      _sd_alg: "sha-256",
      _sd: [
        encodeBase64Url(sha256(asciiBytes(discEmail))),
        encodeBase64Url(sha256(asciiBytes(discDomain))),
      ],
    };
    const signingInput = `${enc(childHeader)}.${enc(childPayload)}`;
    const issuerSig = ed25519.sign(asciiBytes(signingInput), issuerSeed);
    const childSdJwt = [`${signingInput}.${encodeBase64Url(issuerSig)}`, discEmail, discDomain, ""].join("~");

    const verifiedChild = verifyHeldKeyEmailCredential(childSdJwt, {
      now,
      issuerSet,
      acceptedIssuers: [{ issuerDid: vectors.keys.issuerDid, kid: vectors.keys.issuerKid }],
      didMethods: { issuer: ["web"] },
      holderDid: vectors.keys.targetDid,
    });
    expect(verifiedChild.subject).toBe(vectors.keys.targetDid);
    expect(verifiedChild.holderJwk).toEqual(vectors.childClaimsWithoutSd.cnf.jwk);
    expect(verifiedChild.credentialId).toBe(vectors.childClaimsWithoutSd.jti);
    expect(verifiedChild.issuedAt).toEqual(new Date(vectors.childClaimsWithoutSd.iat * 1000));
    expect(verifiedChild.expiresAt).toEqual(new Date(vectors.childClaimsWithoutSd.exp * 1000));
    expect(verifiedChild.claims).toEqual({ email: vectors.source.email, emailDomain: "example.com" });

    // Validate full witness rebind response with held-credential verifier callback
    const rebindResponse = {
      ...vectors.rebindResponseWithoutCredential,
      credential: childSdJwt,
      credentialDigest: computeRebindCredentialHash(childSdJwt),
    };
    const validatedResponse = validateWitnessRebindResponse(rebindResponse, {
      targetProfile: EMAIL_KEY_HELD_PROFILE,
      targetDid: vectors.keys.targetDid,
      sourceExp: vectors.times.sourceExp,
      nowSeconds: vectors.times.now,
      issuerNotBeforeSeconds: Date.parse(vectors.keys.issuerKeyValidFrom) / 1000,
      verifyCredential: (sdJwt) =>
        verifyHeldKeyEmailCredential(sdJwt, {
          now,
          issuerSet,
          acceptedIssuers: [{ issuerDid: vectors.keys.issuerDid, kid: vectors.keys.issuerKid }],
          didMethods: { issuer: ["web"] },
          holderDid: vectors.keys.targetDid,
        }),
    });
    expect(validatedResponse.credentialId).toBe(vectors.childClaimsWithoutSd.jti);
    expect(validatedResponse.originalVerifiedAtSeconds).toBe(vectors.times.sourceIat);

    // Select emailDomain only and verify real Ed25519 kb+jwt presentation
    const domainOnly = selectDisclosures(childSdJwt, ["emailDomain"]);
    const audience = "https://forum.example.com";
    const nonceStore = new InMemorySessionNonceStore();
    const keyPinStore = new InMemoryAccountKeyPinStore();
    const sessionNonce = nonceStore.issue(audience, "sess_vec_1");
    const kbHeader = { alg: "EdDSA", typ: "kb+jwt" };
    const kbPayload = {
      aud: audience,
      iat: vectors.times.now,
      nonce: sessionNonce,
      sd_hash: sdHash(domainOnly),
    };
    const kbInput = `${enc(kbHeader)}.${enc(kbPayload)}`;
    const kbSig = ed25519.sign(asciiBytes(kbInput), targetSeed);
    const presentation = `${domainOnly}${kbInput}.${encodeBase64Url(kbSig)}`;

    const verifiedPres = await verifyHeldKeyPresentation(presentation, {
      now,
      issuerSet,
      acceptedIssuers: [{ issuerDid: vectors.keys.issuerDid, kid: vectors.keys.issuerKid }],
      acceptedProfiles: [{ profile: EMAIL_KEY_HELD_PROFILE, profileVersion: 1 }],
      didMethods: { issuer: ["web"] },
      audience,
      nonceStore,
      sessionId: "sess_vec_1",
      accountId: "acct_vec_owner",
      keyPinStore,
    });
    expect(verifiedPres.subject).toBe(vectors.keys.targetDid);
    expect(verifiedPres.pinStatus).toBe("pinned");
    expect(verifiedPres.claims).toEqual({ emailDomain: "example.com" });
  });
});
