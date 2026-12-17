import { describe, expect, it } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  buildSigningKbJwtFacts,
  buildSigningKeyAdminFacts,
  buildSigningKeyDeleteFacts,
  buildWitnessRebindRequest,
  bucketRebindIssuedAt,
  clampRebindExpiryDown,
  clampSigningCaveats,
  createOpaqueAppAlias,
  assertOpaqueAppAlias,
  assertValidSigningAudience,
  DEFAULT_WITNESS_ORIGINS,
  EMAIL_CREDENTIAL_VCT,
  EMAIL_HELD_PROFILE_ID,
  EMAIL_KEY_HELD_PROFILE_ID,
  encodeBase64UrlBytes,
  formatOpaqueComputeInvokePath,
  formatSigningKeyResource,
  formatSigningPrefixResource,
  isOpaqueAppAlias,
  nodeSupportsSigningKeys,
  parseSigningDidKey,
  parseSigningResource,
  REBIND_BATCH_APPROVAL_SCHEMA,
  REBIND_OWNER_APPROVAL_SCHEMA,
  REBIND_PROOF_TYPE,
  REBIND_REQUEST_SCHEMA,
  REBIND_RESPONSE_SCHEMA,
  SIGNING_FEATURE,
  SIGNING_KEY_BLOCK_ABILITY,
  SIGNING_KEY_CREATE_ABILITY,
  SIGNING_KEY_DELETE_ABILITY,
  SIGNING_KEY_PURPOSE,
  SIGNING_KEY_UNBLOCK_ABILITY,
  SIGNING_SIGN_KB_JWT_ABILITY,
  SigningKeyClient,
  SigningKeyError,
  signingDidKeyFromPublicKey,
  signingJwkFromPublicKey,
  signingResourceContains,
  SigningResourceError,
  SigningValidationError,
  validateRebindBatchRenewalRequest,
  validateSigningCaveats,
  validateWitnessRebindResponse,
  type SigningCaveats,
  type SigningCrypto,
  type SigningKeyClientConfig,
  type SigningKeyInvocationInput,
} from "./index";

const OWNER = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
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

const encJson = (value: unknown) =>
  encodeBase64UrlBytes(new TextEncoder().encode(JSON.stringify(value)));

function makeSdJwtWithoutKb(claims: [string, string][]): string {
  const discs = claims.map(([name, val]) => encJson(["salt123", name, val]));
  return [`${encJson({ alg: "EdDSA", typ: "vc+sd-jwt", kid: "did:web:issuer.credentials.org#k1" })}.${encJson({ iss: "did:web:issuer.credentials.org" })}.sig`, ...discs, ""].join("~");
}

const cryptoImpl: SigningCrypto = {
  sha256: (bytes) => sha256(bytes),
  randomBytes: (len) => Uint8Array.from({ length: len }, (_, i) => (i * 17 + 5) & 0xff),
};

describe("tinycloud.signing resource URN grammar", () => {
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

  it("rejects non-canonical owners, disallowed DID methods, and malformed paths", () => {
    expect(() => formatSigningKeyResource(OWNER.toLowerCase(), PATH)).toThrow(SigningResourceError);
    expect(() => formatSigningKeyResource("did:ethr:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed", PATH)).toThrow(SigningResourceError);
    expect(() => formatSigningKeyResource("did:web:example.com", PATH)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:other/${PATH}`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/../secret`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/a/b/c/d/e/f/g/h/i`)).toThrow(SigningResourceError);
    expect(() => parseSigningResource(`urn:tinycloud:signing:${OWNER}:credentials/BadCase`)).toThrow(SigningResourceError);
  });

  it("gates on exact signing-keys-v1 /info feature", () => {
    expect(nodeSupportsSigningKeys({ features: [SIGNING_FEATURE] })).toBe(true);
    expect(nodeSupportsSigningKeys({ features: ["encryption-named-keys-v1"] })).toBe(false);
    expect(nodeSupportsSigningKeys(null)).toBe(false);
  });
});

describe("opaque app aliases, signing caveats, and Principle #22 clamping", () => {
  it("generates and validates opaque app aliases and compute invoke paths", () => {
    const alias = createOpaqueAppAlias((n) => Uint8Array.from({ length: n }, (_, i) => i + 1));
    expect(isOpaqueAppAlias(alias)).toBe(true);
    expect(formatOpaqueComputeInvokePath(alias, "prove-email-domain")).toBe(
      `/${alias}/compute/bindings/prove-email-domain`,
    );

    for (const bad of [
      "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
      "app_0x5aaeb605",
      "did:pkh:eip155:1:0x1111",
      "short",
      "bad/alias",
    ]) {
      expect(isOpaqueAppAlias(bad)).toBe(false);
      expect(() => assertOpaqueAppAlias(bad)).toThrow(SigningValidationError);
    }
  });

  it("enforces mandatory non-empty caveats and refuses witness audiences", () => {
    const valid: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };
    expect(validateSigningCaveats(valid).allowedDisclosures).toEqual(["/emailDomain"]);

    for (const witness of DEFAULT_WITNESS_ORIGINS) {
      try {
        assertValidSigningAudience(witness);
        throw new Error("expected witness rejection");
      } catch (err) {
        expect(err).toBeInstanceOf(SigningValidationError);
        expect((err as SigningValidationError).code).toBe("WITNESS_AUDIENCE_FORBIDDEN");
      }
      expect(() => validateSigningCaveats({ ...valid, allowedAudiences: [witness] })).toThrow(SigningValidationError);
    }

    expect(() => validateSigningCaveats({ ...valid, allowedDisclosures: [] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedDisclosures: ["/*"] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedAudiences: [] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, allowedAudiences: ["https://forum.example.com:443"] })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, maxTtlSeconds: 0 })).toThrow(SigningValidationError);
    expect(() => validateSigningCaveats({ ...valid, maxInvocations: 0 })).toThrow(SigningValidationError);

    const clamped = clampSigningCaveats(
      { ...valid, maxTtlSeconds: 3600, maxInvocations: 500 },
      { maxTtlSeconds: 600, maxInvocations: 25, credentialExpiresAtSeconds: 10_180, nowSeconds: 10_000 },
    );
    expect(clamped.maxTtlSeconds).toBe(180);
    expect(clamped.maxInvocations).toBe(25);

    expect(() =>
      clampSigningCaveats(valid, { maxTtlSeconds: 600, maxInvocations: 25, credentialExpiresAtSeconds: 10_000, nowSeconds: 10_000 }),
    ).toThrow(SigningValidationError);
  });

  it("clamps re-bind exp DOWN and buckets iat without crossing issuer notBefore", () => {
    const now = 1_760_001_234;
    const sourceExp = 1_760_090_500;
    const clamped = clampRebindExpiryDown({ sourceExp, requestedExp: sourceExp + 86_400, nowSeconds: now, bucketSeconds: 3600 });
    expect(clamped).toBe(Math.floor(sourceExp / 3600) * 3600);
    expect(clamped).toBeLessThanOrEqual(sourceExp);

    expect(() => clampRebindExpiryDown({ sourceExp: now, nowSeconds: now })).toThrow(SigningValidationError);
    expect(() => clampRebindExpiryDown({ sourceExp: now + 60, nowSeconds: now, bucketSeconds: 3600 })).toThrow(SigningValidationError);

    const nbf = 1_760_001_000;
    expect(bucketRebindIssuedAt({ nowSeconds: 1_760_001_500, issuerNotBeforeSeconds: nbf, bucketSeconds: 3600 })).toBe(nbf);
    expect(bucketRebindIssuedAt({ nowSeconds: 1_760_004_500, issuerNotBeforeSeconds: nbf, bucketSeconds: 3600 })).toBe(1_760_004_000);
  });

  it("builds and validates symmetric D2 re-bind requests, responses, and yearly batch renewal", () => {
    const now = 1_760_010_000;
    const sourceExp = now + 100_000;
    const sourceSdJwt = makeSdJwtWithoutKb([["email", "alice@tinycloud.xyz"], ["emailDomain", "tinycloud.xyz"]]);
    const alias = createOpaqueAppAlias((n) => Uint8Array.from({ length: n }, (_, i) => i + 3));
    const witnessAud = "https://issuer.credentials.org";

    const reqPkhToKey = buildWitnessRebindRequest({
      direction: "pkh-to-key",
      sourceProfile: EMAIL_HELD_PROFILE_ID,
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
      sourceCredential: sourceSdJwt,
      sourceExp,
      requestedExp: sourceExp + 50_000,
      nowSeconds: now,
      targetDid: KEY_DID,
      challengeNonce: NONCE,
      audience: witnessAud,
      ownerApproval: {
        schema: REBIND_OWNER_APPROVAL_SCHEMA,
        ownerDid: OWNER,
        approvedTargetDids: [KEY_DID],
        issuedAt: now - 10,
        expiresAt: now + 300,
        proofSignature: "0xsig",
      },
      targetProofOfPossession: {
        type: REBIND_PROOF_TYPE,
        targetDid: KEY_DID,
        nonce: NONCE,
        audience: witnessAud,
        signature: "ed25519sig",
      },
      appAlias: alias,
    });
    expect(reqPkhToKey.schema).toBe(REBIND_REQUEST_SCHEMA);
    expect(reqPkhToKey.requestedExp).toBeLessThanOrEqual(sourceExp);
    expect(reqPkhToKey.targetJwk).toEqual(KEY_JWK);

    const reqKeyToPkh = buildWitnessRebindRequest({
      direction: "key-to-pkh",
      sourceProfile: EMAIL_KEY_HELD_PROFILE_ID,
      targetProfile: EMAIL_HELD_PROFILE_ID,
      sourceCredential: sourceSdJwt,
      sourceExp,
      nowSeconds: now,
      targetDid: OWNER,
      challengeNonce: NONCE,
      audience: witnessAud,
      ownerApproval: {
        schema: REBIND_OWNER_APPROVAL_SCHEMA,
        ownerDid: OWNER,
        approvedTargetDids: [OWNER],
        issuedAt: now - 10,
        expiresAt: now + 300,
        proofSignature: "0xsig",
      },
      targetProofOfPossession: {
        type: REBIND_PROOF_TYPE,
        targetDid: OWNER,
        nonce: NONCE,
        audience: witnessAud,
        signature: "0xpop",
      },
    });
    expect(reqKeyToPkh.targetJwk).toBeUndefined();

    const validResponse = validateWitnessRebindResponse(
      {
        schema: REBIND_RESPONSE_SCHEMA,
        direction: "pkh-to-key",
        profile: EMAIL_KEY_HELD_PROFILE_ID,
        profileVersion: 1,
        vct: EMAIL_CREDENTIAL_VCT,
        targetDid: KEY_DID,
        targetJwk: KEY_JWK,
        sdJwt: sourceSdJwt,
        credentialId: "urn:uuid:33333333-3333-4333-8333-333333333333",
        issuedAt: now,
        expiresAt: reqPkhToKey.requestedExp,
        mailboxVerifiedAt: now - 86_400,
        remainingRebinds: 4,
        appAlias: alias,
      },
      {
        direction: "pkh-to-key",
        targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
        targetDid: KEY_DID,
        sourceExp,
        issuerNotBeforeSeconds: now - 10_000,
      },
    );
    expect(validResponse.expiresAt).toBeLessThanOrEqual(sourceExp);

    // Witness response exceeding sourceExp or falsifying mailboxVerifiedAt is refused
    expect(() =>
      validateWitnessRebindResponse(
        {
          ...validResponse,
          expiresAt: sourceExp + 1,
        },
        {
          direction: "pkh-to-key",
          targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          targetDid: KEY_DID,
          sourceExp,
          issuerNotBeforeSeconds: now - 10_000,
        },
      ),
    ).toThrow(SigningValidationError);

    expect(() =>
      validateWitnessRebindResponse(
        {
          ...validResponse,
          mailboxVerifiedAt: validResponse.issuedAt + 1,
        },
        {
          direction: "pkh-to-key",
          targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          targetDid: KEY_DID,
          sourceExp,
          issuerNotBeforeSeconds: now - 10_000,
        },
      ),
    ).toThrow(SigningValidationError);

    const batch = validateRebindBatchRenewalRequest(
      {
        schema: REBIND_BATCH_APPROVAL_SCHEMA,
        ownerDid: OWNER,
        rootCredentialHash: reqPkhToKey.sourceCredentialHash,
        rootExp: sourceExp,
        requestedExp: sourceExp,
        targets: [
          {
            appAlias: alias,
            keyPath: "apps/forum",
            targetDid: KEY_DID,
            targetJwk: KEY_JWK,
            targetProofOfPossession: reqPkhToKey.targetProofOfPossession,
          },
          {
            appAlias: "app_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            keyPath: "apps/notes",
            targetDid: KEY_DID_2,
            targetJwk: KEY_JWK_2,
            targetProofOfPossession: {
              type: REBIND_PROOF_TYPE,
              targetDid: KEY_DID_2,
              nonce: NONCE,
              audience: witnessAud,
              signature: "sig2",
            },
          },
        ],
        ownerApproval: {
          schema: REBIND_OWNER_APPROVAL_SCHEMA,
          ownerDid: OWNER,
          approvedTargetDids: [KEY_DID, KEY_DID_2],
          issuedAt: now - 5,
          expiresAt: now + 300,
          proofSignature: "0xbatchsig",
        },
      },
      now,
    );
    expect(batch.targets).toHaveLength(2);
  });
});

describe("SigningKeyClient (tinycloud.signing/*)", () => {
  interface Recorded {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  }

  function makeHarness(handler: (req: Recorded) => Response) {
    const requests: Recorded[] = [];
    const invocations: SigningKeyInvocationInput[] = [];
    const config: SigningKeyClientConfig = {
      host: HOST,
      crypto: cryptoImpl,
      defaultOwnerDid: () => OWNER,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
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

  it("exercises createKey, describeKey, signKbJwt, blockKey, unblockKey, and deleteKey", async () => {
    const domainOnlySdJwt = makeSdJwtWithoutKb([["emailDomain", "tinycloud.xyz"]]);
    const expectedSdHash = encodeBase64UrlBytes(sha256(new TextEncoder().encode(domainOnlySdJwt)));
    const kbJwt = `${encJson({ alg: "EdDSA", typ: "kb+jwt" })}.${encJson({ aud: AUDIENCE, iat: 1_760_000_000, nonce: NONCE, sd_hash: expectedSdHash })}.kbsig`;

    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/keys`) {
        return new Response(JSON.stringify(descriptorPayload({ appAlias: "app_0123456789abcdef0123456789abcdef" })), { status: 201 });
      }
      if (req.method === "GET" && req.url === `${HOST}/signing/keys/${OWNER}/credentials/${PATH}`) {
        return new Response("key_not_found: missing", { status: 404 });
      }
      if (req.method === "POST" && req.url === `${HOST}/signing/sign/kb-jwt`) {
        return new Response(
          JSON.stringify({
            presentation: `${domainOnlySdJwt}${kbJwt}`,
            kbJwt,
            holderDid: KEY_DID,
            sdHash: expectedSdHash,
            keyVersion: 1,
            issuedAt: 1_760_000_000,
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
      issuedAtSeconds: 1_760_000_000,
    });
    expect(signed.presentation).toBe(`${domainOnlySdJwt}${kbJwt}`);
    expect(signed.kbJwt).toBe(kbJwt);
    expect(signed.sdHash).toBe(expectedSdHash);

    const blocked = await h.client.blockKey(PATH);
    expect(blocked.state).toBe("blocked");
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_BLOCK_ABILITY);

    const unblocked = await h.client.unblockKey(PATH);
    expect(unblocked.state).toBe("active");
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_UNBLOCK_ABILITY);

    const deleted = await h.client.deleteKey(PATH);
    expect(deleted.deleted).toBe(true);
    expect(deleted.ledgerSeq).toBe(7);
    expect(h.invocations.at(-1)!.action).toBe(SIGNING_KEY_DELETE_ABILITY);

    // Check fact builders
    expect(buildSigningKeyAdminFacts({ crypto: cryptoImpl, targetNode: NODE_DID, keyResource: KEY_URN, action: SIGNING_KEY_CREATE_ABILITY, body: {} }).ownerDid).toBe(OWNER);
    expect(buildSigningKbJwtFacts({ crypto: cryptoImpl, targetNode: NODE_DID, keyResource: KEY_URN, aud: AUDIENCE, sdHash: expectedSdHash, body: {} }).purpose).toBe(SIGNING_KEY_PURPOSE);
    expect(buildSigningKeyDeleteFacts({ crypto: cryptoImpl, targetNode: NODE_DID, keyResource: KEY_URN, nonce: NONCE, body: {} }).nonce).toBe(NONCE);
  });

  it("refuses witness audience and unapproved disclosures locally before network calls", async () => {
    const h = makeHarness(() => {
      throw new Error("should not call fetch");
    });

    const caveats: SigningCaveats = {
      allowedDisclosures: ["/emailDomain"],
      allowedAudiences: [AUDIENCE],
      credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
      credentialType: EMAIL_CREDENTIAL_VCT,
      maxTtlSeconds: 300,
      maxInvocations: 10,
    };

    // Witness audience rejected before any network call
    await expect(
      h.client.signKbJwt(PATH, {
        aud: "https://issuer.credentials.org",
        nonce: NONCE,
        sdJwtWithoutKb: makeSdJwtWithoutKb([["emailDomain", "tinycloud.xyz"]]),
        caveats,
      }),
    ).rejects.toMatchObject({ code: "WITNESS_AUDIENCE_FORBIDDEN" });

    // Unapproved /email disclosure rejected before any network call
    await expect(
      h.client.signKbJwt(PATH, {
        aud: AUDIENCE,
        nonce: NONCE,
        sdJwtWithoutKb: makeSdJwtWithoutKb([["email", "alice@tinycloud.xyz"], ["emailDomain", "tinycloud.xyz"]]),
        caveats,
      }),
    ).rejects.toMatchObject({ code: "CAVEAT_VIOLATION" });

    // Unapproved audience rejected before any network call
    await expect(
      h.client.signKbJwt(PATH, {
        aud: "https://evil.example.com",
        nonce: NONCE,
        sdJwtWithoutKb: makeSdJwtWithoutKb([["emailDomain", "tinycloud.xyz"]]),
        caveats,
      }),
    ).rejects.toMatchObject({ code: "CAVEAT_VIOLATION" });

    expect(h.requests).toHaveLength(0);
    expect(h.invocations).toHaveLength(0);
  });

  it("maps node plain-text error codes cleanly", async () => {
    const domainOnlySdJwt = makeSdJwtWithoutKb([["emailDomain", "tinycloud.xyz"]]);
    const h = makeHarness((req) => {
      if (req.url === `${HOST}/info`) {
        return new Response(JSON.stringify({ nodeId: NODE_DID, features: [SIGNING_FEATURE] }), { status: 200 });
      }
      return new Response("key_blocked: key is blocked by owner", { status: 403 });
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
      expect((error as SigningKeyError).code).toBe("KEY_BLOCKED");
      expect((error as SigningKeyError).nodeCode).toBe("key_blocked");
    }
  });
});
