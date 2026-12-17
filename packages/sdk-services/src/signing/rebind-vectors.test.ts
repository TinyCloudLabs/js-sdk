import { describe, expect, it } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { hexDecode, hexEncode, utf8Encode } from "../encryption/canonical";
import {
  EMAIL_CREDENTIAL_VCT,
  EMAIL_HELD_PROFILE_ID,
  EMAIL_KEY_HELD_PROFILE_ID,
  MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS,
  MAX_OWNER_APPROVAL_TTL_SECONDS,
  MAX_TARGETS_PER_APPROVAL,
  OWNER_APPROVAL_FUTURE_SKEW_SECONDS,
  REBIND_AUDIENCE,
  REBIND_CHALLENGE_ENDPOINT,
  REBIND_CHALLENGE_NONCE_PATTERN,
  REBIND_CHALLENGE_TTL_SECONDS,
  REBIND_CHALLENGE_TYPE,
  REBIND_ENDPOINT,
  REBIND_OWNER_APPROVAL_TYPE,
  REBIND_RESULT_TYPE,
  REBIND_SOURCE_PROOF_TYPE,
  REBIND_TARGET_POP_TYPE,
  REBIND_TIME_BUCKET_SECONDS,
  SigningValidationError,
  buildRebindOwnerApprovalSigningInput,
  buildRebindSourceProofSigningInput,
  buildRebindTargetPopSigningInput,
  buildWitnessRebindChallengeRequest,
  buildWitnessRebindRequest,
  computeRebindCredentialHash,
  encodeBase64UrlBytes,
  parseRfc3339Seconds,
  parseWitnessRebindError,
  validateWitnessRebindChallengeResponse,
  validateWitnessRebindResponse,
} from "./index";

const VECTOR_URL = new URL("./fixtures/credential-rebind-v1/vectors.json", import.meta.url);
const rawVectorBytes = await Bun.file(VECTOR_URL).bytes();
const vectors = JSON.parse(new TextDecoder().decode(rawVectorBytes));

const encJson = (value: unknown) => encodeBase64UrlBytes(utf8Encode(JSON.stringify(value)));

describe("OpenCredentials#312 credential-rebind-v1 wire vectors", () => {
  it("matches authoritative vector SHA-256 and protocol constants", () => {
    expect(hexEncode(sha256(rawVectorBytes))).toBe(
      "877e56661d5cbf00d0d7aab15dc84fef327cc6bccbeb15159f0813ae99b88360",
    );
    expect(vectors.endpoints.challenge).toBe(`POST ${REBIND_CHALLENGE_ENDPOINT}`);
    expect(vectors.endpoints.rebind).toBe(`POST ${REBIND_ENDPOINT}`);
    expect(vectors.constants.audience).toBe(REBIND_AUDIENCE);
    expect(vectors.constants.challengeTtlSeconds).toBe(REBIND_CHALLENGE_TTL_SECONDS);
    expect(vectors.constants.challengeType).toBe(REBIND_CHALLENGE_TYPE);
    expect(vectors.constants.credentialTtlSeconds).toBe(MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS);
    expect(vectors.constants.maxOwnerApprovalTtlSeconds).toBe(MAX_OWNER_APPROVAL_TTL_SECONDS);
    expect(vectors.constants.maxTargetsPerApproval).toBe(MAX_TARGETS_PER_APPROVAL);
    expect(vectors.constants.ownerApprovalFutureSkewSeconds).toBe(OWNER_APPROVAL_FUTURE_SKEW_SECONDS);
    expect(vectors.constants.ownerApprovalType).toBe(REBIND_OWNER_APPROVAL_TYPE);
    expect(vectors.constants.resultType).toBe(REBIND_RESULT_TYPE);
    expect(vectors.constants.sourceProofType).toBe(REBIND_SOURCE_PROOF_TYPE);
    expect(vectors.constants.targetPopType).toBe(REBIND_TARGET_POP_TYPE);
    expect(vectors.constants.timeBucketSeconds).toBe(REBIND_TIME_BUCKET_SECONDS);
    expect(REBIND_CHALLENGE_NONCE_PATTERN.test(vectors.fixedRandomness.challengeNonce)).toBe(true);
  });

  it("matches challenge request/response and canonical signing inputs byte-for-byte", () => {
    expect(computeRebindCredentialHash(vectors.source.credential)).toBe(vectors.source.credentialHash);

    expect(
      buildWitnessRebindChallengeRequest({
        sourceCredential: vectors.source.credential,
        targetDid: vectors.challengeRequest.targetDid,
        ownerRootDid: vectors.challengeRequest.ownerRootDid,
      }),
    ).toEqual(vectors.challengeRequest);

    const validatedChallenge = validateWitnessRebindChallengeResponse(vectors.challengeResponse, {
      sourceCredentialHash: vectors.challengeRequest.sourceCredentialHash,
      targetDid: vectors.challengeRequest.targetDid,
      ownerRootDid: vectors.challengeRequest.ownerRootDid,
      nowSeconds: vectors.times.now,
    });
    expect(validatedChallenge.nonce).toBe(vectors.fixedRandomness.challengeNonce);
    expect(validatedChallenge.expiresAtSeconds).toBe(
      parseRfc3339Seconds(vectors.challengeResponse.expiresAt, "expiresAt"),
    );

    expect(buildRebindOwnerApprovalSigningInput(vectors.ownerApprovalPayload)).toBe(
      vectors.ownerApprovalSigningInput,
    );
    expect(buildRebindSourceProofSigningInput(vectors.sourceProofPayload)).toBe(
      vectors.sourceProofSigningInput,
    );
    expect(buildRebindTargetPopSigningInput(vectors.targetPopPayload)).toBe(
      vectors.targetPopSigningInput,
    );
  });

  it("verifies full rebindRequest cryptographic proofs and refuses tampered proofs", () => {
    const built = buildWitnessRebindRequest({
      ...vectors.rebindRequest,
      nowSeconds: vectors.times.now,
    });
    expect(built).toEqual(vectors.rebindRequest);

    // Flipping a hex nibble in ownerApproval.signature must fail EIP-191 verification
    const badOwnerSig =
      vectors.rebindRequest.ownerApproval.signature.slice(0, -1) +
      (vectors.rebindRequest.ownerApproval.signature.endsWith("0") ? "1" : "0");
    expect(() =>
      buildWitnessRebindRequest({
        ...vectors.rebindRequest,
        ownerApproval: {
          ...vectors.rebindRequest.ownerApproval,
          signature: badOwnerSig,
        },
        nowSeconds: vectors.times.now,
      }),
    ).toThrow(SigningValidationError);

    // Flipping a hex nibble in sourceProof.signature must fail EIP-191 verification
    const badSourceSig =
      vectors.rebindRequest.sourceProof.signature.slice(0, -1) +
      (vectors.rebindRequest.sourceProof.signature.endsWith("0") ? "1" : "0");
    expect(() =>
      buildWitnessRebindRequest({
        ...vectors.rebindRequest,
        sourceProof: {
          ...vectors.rebindRequest.sourceProof,
          signature: badSourceSig,
        },
        nowSeconds: vectors.times.now,
      }),
    ).toThrow(SigningValidationError);

    // Mutating targetProof.signature must fail Ed25519 verification
    const targetSig = vectors.rebindRequest.targetProof.signature;
    const badTargetSig = `${targetSig.slice(0, -1)}${targetSig.endsWith("A") ? "B" : "A"}`;
    expect(() =>
      buildWitnessRebindRequest({
        ...vectors.rebindRequest,
        targetProof: {
          ...vectors.rebindRequest.targetProof,
          signature: badTargetSig,
        },
        nowSeconds: vectors.times.now,
      }),
    ).toThrow(SigningValidationError);
  });

  it("verifies signed rebindResult SD-JWT and parses witness error payloads", () => {
    const issuerSeed = hexDecode(vectors.keys.issuerSeedHex);
    const issuerPublicKey = ed25519.getPublicKey(issuerSeed);

    const discEmail = encJson(["salt_email", "email", vectors.source.email]);
    const discDomain = encJson(["salt_domain", "emailDomain", "example.com"]);
    const headerB64 = encJson({ alg: "EdDSA", typ: "vc+sd-jwt", kid: vectors.keys.issuerKid });
    const payloadB64 = encJson({
      ...vectors.childClaimsWithoutSd,
      _sd_alg: "sha-256",
      _sd: [
        encodeBase64UrlBytes(sha256(utf8Encode(discEmail))),
        encodeBase64UrlBytes(sha256(utf8Encode(discDomain))),
      ],
    });
    const sig = ed25519.sign(utf8Encode(`${headerB64}.${payloadB64}`), issuerSeed);
    const childSdJwt = [`${headerB64}.${payloadB64}.${encodeBase64UrlBytes(sig)}`, discEmail, discDomain, ""].join(
      "~",
    );

    const response = {
      ...vectors.rebindResponseWithoutCredential,
      credential: childSdJwt,
      credentialDigest: computeRebindCredentialHash(childSdJwt),
    };

    const verified = validateWitnessRebindResponse(response, {
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      targetDid: vectors.keys.targetDid,
      sourceExp: vectors.times.sourceExp,
      nowSeconds: vectors.times.now,
      issuerNotBeforeSeconds: parseRfc3339Seconds(vectors.keys.issuerKeyValidFrom, "issuerKeyValidFrom"),
      issuerKey: {
        issuerDid: vectors.keys.issuerDid,
        issuerKid: vectors.keys.issuerKid,
        publicKey: issuerPublicKey,
        notBeforeSeconds: parseRfc3339Seconds(vectors.keys.issuerKeyValidFrom, "issuerKeyValidFrom"),
      },
    });
    expect(verified.profile).toBe(EMAIL_KEY_HELD_PROFILE_ID);
    expect(verified.credentialId).toBe(vectors.childClaimsWithoutSd.jti);
    expect(verified.claims).toEqual({ email: vectors.source.email, emailDomain: "example.com" });
    expect(verified.issuedAtSeconds).toBe(vectors.childClaimsWithoutSd.iat);
    expect(verified.expiresAtSeconds).toBe(vectors.childClaimsWithoutSd.exp);
    expect(verified.originalVerifiedAtSeconds).toBe(vectors.times.sourceIat);

    const err403 = parseWitnessRebindError(403, vectors.errors.directDidKeySource);
    expect(err403).toEqual({
      status: 403,
      type: "tinycloud.credentials/error/v1",
      code: "REBIND_OWNER_NOT_RECORDED",
      recoverable: false,
      state: "request_rejected",
      message: vectors.errors.directDidKeySource.message,
    });
    const err409 = parseWitnessRebindError(409, vectors.errors.replayedNonce);
    expect(err409).toEqual({
      status: 409,
      type: "tinycloud.credentials/error/v1",
      code: "NONCE_REPLAYED",
      recoverable: false,
      state: "nonce_replayed",
    });

    // Confirm source and target profile identifiers match OpenCredentials#312
    expect(vectors.sourceProofPayload.sourceProfile).toBe(EMAIL_HELD_PROFILE_ID);
    expect(vectors.sourceProofPayload.targetProfile).toBe(EMAIL_KEY_HELD_PROFILE_ID);
    expect(vectors.childClaimsWithoutSd.vct).toBe(EMAIL_CREDENTIAL_VCT);
  });
});
