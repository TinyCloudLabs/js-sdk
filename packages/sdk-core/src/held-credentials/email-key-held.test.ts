import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha256";
import {
  EMAIL_HELD_ROW,
  EMAIL_KEY_HELD_PROFILE,
  EMAIL_KEY_HELD_ROW,
  HeldCredentialError,
  InMemoryAccountKeyPinStore,
  InMemoryNonceStore,
  InMemorySessionNonceStore,
  KB_JWT_MAX_AGE_SECONDS,
  KB_JWT_MAX_FUTURE_SKEW_SECONDS,
  KB_JWT_MAX_PRESENTATION_CHARS,
  KEY_BINDING_DOMAIN,
  assertValidKbAudience,
  didKeyFromEd25519PublicKey,
  ed25519JwkFromPublicKey,
  keyDidPrincipalsEqual,
  parseEd25519DidKey,
  parseEd25519PublicJwk,
  parseIssuerSet,
  toChecksumAddress,
  verifyHeldEmailCredential,
  verifyHeldKeyEmailCredential,
  verifyHeldKeyPresentation,
  verifyHeldPresentation,
  type VerifyHeldKeyPresentationOptions,
} from "./index";
import { asciiBytes, bytesToHex, encodeBase64Url } from "./encoding";
import { selectDisclosures, sdHash } from "./credential";
import { rowPermitsIssuer } from "./rows";

const enc = (value: unknown) =>
  encodeBase64Url(new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)));
const seed = (n: number) => Uint8Array.from({ length: 32 }, (_, i) => (i + n) & 0xff);

const ISSUER_DID = "did:web:issuer.credentials.org";
const ISSUER_KID = `${ISSUER_DID}#issuing-1`;
const ISSUER_SEED = seed(1);
const ISSUER_PUB = ed25519.getPublicKey(ISSUER_SEED);

const OTHER_ISSUER_DID = "did:web:orgb.credentials.org";
const ORG_ISSUER_DID = `did:web:o${"a".repeat(26)}.orgs.credentials.org`;

const KEY_SEED_1 = seed(21);
const KEY_PUB_1 = ed25519.getPublicKey(KEY_SEED_1);
const KEY_DID_1 = didKeyFromEd25519PublicKey(KEY_PUB_1);
const KEY_JWK_1 = ed25519JwkFromPublicKey(KEY_PUB_1);

const KEY_SEED_2 = seed(42);
const KEY_PUB_2 = ed25519.getPublicKey(KEY_SEED_2);
const KEY_DID_2 = didKeyFromEd25519PublicKey(KEY_PUB_2);
const KEY_JWK_2 = ed25519JwkFromPublicKey(KEY_PUB_2);

const AUDIENCE = "https://forum.example.com";
const OTHER_AUDIENCE = "https://notes.example.com";
const SESSION_A = "sess_alice_1";
const SESSION_A_2 = "sess_alice_2";
const SESSION_B = "sess_bob_1";
const ACCOUNT_A = "acct_alice";
const ACCOUNT_B = "acct_bob";
const NOW = new Date("2026-10-20T00:00:00.000Z");
const NOW_S = NOW.getTime() / 1000;
const DAY = 86400;

const ETH_KEY = secp256k1.utils.randomPrivateKey();
const ETH_ADDR = toChecksumAddress(
  `0x${bytesToHex(keccak_256(secp256k1.getPublicKey(ETH_KEY, false).subarray(1)).subarray(12))}`,
);
const ETH_SUB = `did:pkh:eip155:1:${ETH_ADDR}`;

type Obj = Record<string, unknown>;

function disclosure(name: string, value: string, salt = `salt_${name}`) {
  const text = enc([salt, name, value]);
  return { text, digest: encodeBase64Url(sha256(asciiBytes(text))) };
}

function issuerEntry(extra: Obj = {}): Obj {
  return {
    issuerDid: ISSUER_DID,
    kid: ISSUER_KID,
    alg: "EdDSA",
    publicKey: encodeBase64Url(ISSUER_PUB),
    vcts: ["opencredentials.email/v1"],
    profiles: [EMAIL_KEY_HELD_PROFILE, EMAIL_HELD_ROW.profile],
    notBefore: "2026-10-01T00:00:00Z",
    retiredAt: null,
    notAfter: null,
    ...extra,
  };
}

function buildKeyHeldSdJwt(spec: {
  keyDid?: string;
  jwk?: unknown;
  seed?: Uint8Array;
  iss?: string;
  kid?: string;
  disclosures?: [string, string][];
  payload?: (p: Obj) => Obj;
  header?: (h: Obj) => Obj;
} = {}): string {
  const discs = (spec.disclosures ?? [
    ["email", "alice@tinycloud.xyz"],
    ["emailDomain", "tinycloud.xyz"],
  ]).map(([n, v]) => disclosure(n, v));
  const holderDid = spec.keyDid ?? KEY_DID_1;
  const iat = NOW_S - 1000;
  let payload: Obj = {
    iss: spec.iss ?? ISSUER_DID,
    sub: holderDid,
    iat,
    nbf: iat,
    exp: iat + 365 * DAY,
    jti: "urn:uuid:22222222-2222-4222-8222-222222222222",
    vct: "opencredentials.email/v1",
    profile: EMAIL_KEY_HELD_PROFILE,
    profileVersion: 1,
    holderBinding: { did: holderDid, signingDomain: KEY_BINDING_DOMAIN },
    cnf: { jwk: spec.jwk ?? KEY_JWK_1 },
    status: { method: "none" },
    _sd_alg: "sha-256",
    _sd: discs.map((d) => d.digest),
  };
  if (spec.payload) payload = spec.payload(payload);
  let header: Obj = { alg: "EdDSA", typ: "vc+sd-jwt", kid: spec.kid ?? ISSUER_KID };
  if (spec.header) header = spec.header(header);
  const signingInput = `${enc(header)}.${enc(payload)}`;
  const sig = ed25519.sign(asciiBytes(signingInput), spec.seed ?? ISSUER_SEED);
  return [`${signingInput}.${encodeBase64Url(sig)}`, ...discs.map((d) => d.text), ""].join("~");
}

function buildKbJwt(spec: {
  sdJwtWithoutKb: string;
  aud?: unknown;
  nonce?: unknown;
  iat?: unknown;
  sdHash?: unknown;
  header?: (h: Obj) => Obj;
  payload?: (p: Obj) => Obj;
  signingSeed?: Uint8Array;
  signature?: (sig: Uint8Array) => Uint8Array;
}): string {
  let header: Obj = { alg: "EdDSA", typ: "kb+jwt" };
  if (spec.header) header = spec.header(header);
  let payload: Obj = {
    aud: spec.aud ?? AUDIENCE,
    iat: spec.iat ?? NOW_S,
    nonce: spec.nonce ?? "AbCdEfGhIjKlMnOpQrSt12",
    sd_hash: spec.sdHash ?? sdHash(spec.sdJwtWithoutKb),
  };
  if (spec.payload) payload = spec.payload(payload);
  const input = `${enc(header)}.${enc(payload)}`;
  const rawSig = ed25519.sign(asciiBytes(input), spec.signingSeed ?? KEY_SEED_1);
  const finalSig = spec.signature ? spec.signature(rawSig) : rawSig;
  return `${input}.${encodeBase64Url(finalSig)}`;
}

async function codeOf(run: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof run === "function" ? run() : run);
    return "ok";
  } catch (error) {
    if (error instanceof HeldCredentialError) return error.code;
    throw error;
  }
}

function createHarness() {
  const issuerSet = parseIssuerSet(
    { format: "tinycloud.credentials-issuers/v1", version: 1, issuers: [issuerEntry()] },
    { didMethods: { issuer: ["web"] } },
  );
  const nonceStore = new InMemorySessionNonceStore();
  const keyPinStore = new InMemoryAccountKeyPinStore();
  const options: VerifyHeldKeyPresentationOptions = {
    now: NOW,
    issuerSet,
    acceptedIssuers: [{ issuerDid: ISSUER_DID }],
    acceptedProfiles: [{ profile: EMAIL_KEY_HELD_PROFILE, profileVersion: 1 }],
    didMethods: { issuer: ["web"] },
    audience: AUDIENCE,
    nonceStore,
    sessionId: SESSION_A,
    accountId: ACCOUNT_A,
    keyPinStore,
  };
  return { issuerSet, nonceStore, keyPinStore, options };
}

describe("Ed25519 did:key and RFC 7800/9901 cnf.jwk helpers", () => {
  test("round-trips canonical Ed25519 did:key and OKP JWK", () => {
    expect(KEY_DID_1.startsWith("did:key:z6Mk")).toBe(true);
    const parsedDid = parseEd25519DidKey(KEY_DID_1);
    expect(parsedDid).not.toBeNull();
    expect(parsedDid!.did).toBe(KEY_DID_1);
    expect(parsedDid!.publicKey).toEqual(KEY_PUB_1);
    expect(parsedDid!.jwk).toEqual(KEY_JWK_1);

    const parsedJwk = parseEd25519PublicJwk(KEY_JWK_1);
    expect(parsedJwk).not.toBeNull();
    expect(parsedJwk!.did).toBe(KEY_DID_1);
    expect(keyDidPrincipalsEqual(KEY_DID_1, parsedJwk!.did)).toBe(true);
    expect(keyDidPrincipalsEqual(KEY_DID_1, KEY_DID_2)).toBe(false);
  });

  test("refuses small-order points, wrong multicodec, non-canonical base58, and private or extra JWK fields", () => {
    const smallOrder = Uint8Array.from([1, ...new Array(31).fill(0)]);
    expect(() => didKeyFromEd25519PublicKey(smallOrder)).toThrow(TypeError);
    expect(() => ed25519JwkFromPublicKey(smallOrder)).toThrow(TypeError);

    expect(parseEd25519DidKey("did:key:z6MkInvalid")).toBeNull();
    expect(parseEd25519DidKey(`did:key:z${KEY_DID_1.slice("did:key:z".length, -1)}`)).toBeNull();
    expect(parseEd25519DidKey(`did:key:z${KEY_DID_1.slice("did:key:z".length)}a`)).toBeNull();
    expect(parseEd25519DidKey(`did:key:z${"6".repeat(50_000)}`)).toBeNull();
    expect(parseEd25519DidKey("did:pkh:eip155:1:0x0000000000000000000000000000000000000000")).toBeNull();
    expect(parseEd25519DidKey(`did:key:z1${KEY_DID_1.slice("did:key:z".length)}`)).toBeNull();
    expect(parseEd25519DidKey("did:key:k6Mk")).toBeNull();

    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, d: encodeBase64Url(KEY_SEED_1) })).toBeNull();
    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, kid: "k1" })).toBeNull();
    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, kty: "EC" })).toBeNull();
    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, crv: "X25519" })).toBeNull();
    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, x: encodeBase64Url(smallOrder) })).toBeNull();
    expect(parseEd25519PublicJwk({ ...KEY_JWK_1, x: `${KEY_JWK_1.x}=` })).toBeNull();
  });
});

describe("EMAIL_KEY_HELD_ROW and issuer admission", () => {
  test("EMAIL_KEY_HELD_ROW is frozen and permits only did:web:issuer.credentials.org", () => {
    expect(Object.isFrozen(EMAIL_KEY_HELD_ROW)).toBe(true);
    expect(Object.isFrozen(EMAIL_KEY_HELD_ROW.holder)).toBe(true);
    expect(EMAIL_KEY_HELD_ROW.holder).toEqual({ kind: "key-did" });
    expect(EMAIL_KEY_HELD_ROW.bindingDomain).toBe(KEY_BINDING_DOMAIN);
    expect(rowPermitsIssuer(EMAIL_KEY_HELD_ROW, ISSUER_DID)).toBe(true);
    expect(rowPermitsIssuer(EMAIL_KEY_HELD_ROW, OTHER_ISSUER_DID)).toBe(false);
    expect(rowPermitsIssuer(EMAIL_KEY_HELD_ROW, ORG_ISSUER_DID)).toBe(false);
  });

  test("parseIssuerSet enforces EMAIL_KEY_HELD_ROW permitted issuer even without custom rows", () => {
    expect(() =>
      parseIssuerSet(
        {
          format: "tinycloud.credentials-issuers/v1",
          version: 1,
          issuers: [issuerEntry({ issuerDid: ORG_ISSUER_DID, kid: `${ORG_ISSUER_DID}#k`, profiles: [EMAIL_KEY_HELD_PROFILE] })],
        },
        { didMethods: { issuer: ["web"] } },
      ),
    ).toThrow(HeldCredentialError);
  });
});

describe("verifyHeldKeyEmailCredential (standalone tinycloud.email-key-held/v1)", () => {
  test("accepts valid credential and enforces cnf.jwk and holderDid", async () => {
    const { issuerSet } = createHarness();
    const sdJwt = buildKeyHeldSdJwt();
    const verified = verifyHeldKeyEmailCredential(sdJwt, {
      now: NOW,
      issuerSet,
      acceptedIssuers: [{ issuerDid: ISSUER_DID }],
      didMethods: { issuer: ["web"] },
      holderDid: KEY_DID_1,
    });
    expect(verified.issuer).toBe(ISSUER_DID);
    expect(verified.subject).toBe(KEY_DID_1);
    expect(verified.holderJwk).toEqual(KEY_JWK_1);
    expect(verified.profile).toBe(EMAIL_KEY_HELD_PROFILE);
    expect(verified.claims).toEqual({ email: "alice@tinycloud.xyz", emailDomain: "tinycloud.xyz" });

    expect(
      await codeOf(() =>
        verifyHeldKeyEmailCredential(sdJwt, {
          now: NOW,
          issuerSet,
          acceptedIssuers: [{ issuerDid: ISSUER_DID }],
          didMethods: { issuer: ["web"] },
          holderDid: KEY_DID_2,
        }),
      ),
    ).toBe("nonce-account-mismatch");
  });

  test("refuses missing, malformed, or mismatched cnf.jwk with bad-cnf", async () => {
    const { issuerSet } = createHarness();
    const run = (sdJwt: string) =>
      codeOf(() =>
        verifyHeldKeyEmailCredential(sdJwt, {
          now: NOW,
          issuerSet,
          acceptedIssuers: [{ issuerDid: ISSUER_DID }],
          didMethods: { issuer: ["web"] },
          holderDid: KEY_DID_1,
        }),
      );

    expect(await run(buildKeyHeldSdJwt({ payload: ({ cnf: _, ...p }) => p }))).toBe("bad-cnf");
    expect(await run(buildKeyHeldSdJwt({ payload: (p) => ({ ...p, cnf: { kid: `${KEY_DID_1}#0` } }) }))).toBe("bad-cnf");
    expect(await run(buildKeyHeldSdJwt({ jwk: KEY_JWK_2 }))).toBe("bad-cnf");
    expect(await run(buildKeyHeldSdJwt({ payload: (p) => ({ ...p, cnf: { jwk: KEY_JWK_1, kid: "x" } }) }))).toBe("bad-cnf");
    expect(await run(buildKeyHeldSdJwt({ jwk: { ...KEY_JWK_1, d: encodeBase64Url(KEY_SEED_1) } }))).toBe("bad-cnf");

    const withKb = `${sdJwtWithDomainOnly()}${buildKbJwt({ sdJwtWithoutKb: sdJwtWithDomainOnly() })}`;
    expect(await run(withKb)).toBe("bad-presentation");
  });

  test("EMAIL_HELD_ROW still rejects cnf claim with bad-payload", async () => {
    const { issuerSet } = createHarness();
    const sdJwt = buildKeyHeldSdJwt({
      payload: (p) => ({
        ...p,
        profile: EMAIL_HELD_ROW.profile,
        sub: ETH_SUB,
        holderBinding: { did: ETH_SUB, signingDomain: EMAIL_HELD_ROW.bindingDomain },
        cnf: { jwk: KEY_JWK_1 },
      }),
    });
    expect(
      await codeOf(() =>
        verifyHeldEmailCredential(sdJwt, {
          now: NOW,
          issuerSet,
          acceptedIssuers: [{ issuerDid: ISSUER_DID }],
          didMethods: { issuer: ["web"] },
          owner: ETH_SUB,
        }),
      ),
    ).toBe("bad-payload");
  });
});

function sdJwtWithDomainOnly(spec: Parameters<typeof buildKeyHeldSdJwt>[0] = {}): string {
  return selectDisclosures(buildKeyHeldSdJwt(spec), ["emailDomain"]);
}

describe("verifyHeldKeyPresentation (RFC 9901 kb+jwt + session nonce + first-use did:key pin)", () => {
  test("pins did:key on first use, matches on subsequent uses, and discloses only emailDomain", async () => {
    const h = createHarness();
    const sdJwtWithoutKb = sdJwtWithDomainOnly();

    const nonce1 = h.nonceStore.issue(AUDIENCE, SESSION_A);
    const presentation1 = `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nonce1 })}`;
    const first = await verifyHeldKeyPresentation(presentation1, h.options);
    expect(first).toEqual({
      issuer: ISSUER_DID,
      subject: KEY_DID_1,
      holderJwk: KEY_JWK_1,
      sessionId: SESSION_A,
      accountId: ACCOUNT_A,
      pinStatus: "pinned",
      expiresAt: new Date((NOW_S - 1000 + 365 * DAY) * 1000),
      credentialId: "urn:uuid:22222222-2222-4222-8222-222222222222",
      profile: EMAIL_KEY_HELD_PROFILE,
      profileVersion: 1,
      vct: "opencredentials.email/v1",
      claims: { emailDomain: "tinycloud.xyz" },
    });
    expect("issuedAt" in first).toBe(false);
    expect("subjectAddress" in first).toBe(false);

    // Second presentation with a fresh nonce matches the pinned key
    const nonce2 = h.nonceStore.issue(AUDIENCE, SESSION_A);
    const presentation2 = `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nonce2 })}`;
    const second = await verifyHeldKeyPresentation(presentation2, h.options);
    expect(second.pinStatus).toBe("matched");
    expect(h.keyPinStore.getPinnedKey(AUDIENCE, ACCOUNT_A)).toBe(KEY_DID_1);
    expect(h.keyPinStore.getPinnedAccount(AUDIENCE, KEY_DID_1)).toBe(ACCOUNT_A);
  });

  test("enforces single-use session-bound nonces and separates sessionId from accountId pinning", async () => {
    const h = createHarness();
    const sdJwtWithoutKb = sdJwtWithDomainOnly();
    const nonceA = h.nonceStore.issue(AUDIENCE, SESSION_A);
    const presA = `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nonceA })}`;

    // A nonce minted for Session A is not accepted or consumed under Session B
    expect(
      await codeOf(verifyHeldKeyPresentation(presA, { ...h.options, sessionId: SESSION_B, accountId: ACCOUNT_B })),
    ).toBe("nonce-replayed");

    // Session A's nonce is still unspent and succeeds
    expect(await codeOf(verifyHeldKeyPresentation(presA, h.options))).toBe("ok");

    // A fresh sessionId (SESSION_A_2) for the same durable accountId matches its existing pin
    const nonceA2 = h.nonceStore.issue(AUDIENCE, SESSION_A_2);
    const presA2 = `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nonceA2 })}`;
    expect(
      await codeOf(verifyHeldKeyPresentation(presA2, { ...h.options, sessionId: SESSION_A })),
    ).toBe("nonce-replayed");
    const resA2 = await verifyHeldKeyPresentation(presA2, { ...h.options, sessionId: SESSION_A_2 });
    expect(resA2.pinStatus).toBe("matched");
    expect(resA2.sessionId).toBe(SESSION_A_2);
    expect(resA2.accountId).toBe(ACCOUNT_A);

    // Replaying the spent nonce fails
    expect(await codeOf(verifyHeldKeyPresentation(presA, h.options))).toBe("nonce-replayed");

    // A refused presentation spends its nonce AND does NOT create a key pin
    const nonceFail = h.nonceStore.issue(AUDIENCE, SESSION_B);
    const badSigPres = `${sdJwtWithoutKb}${buildKbJwt({
      sdJwtWithoutKb,
      nonce: nonceFail,
      signingSeed: KEY_SEED_2,
    })}`;
    expect(
      await codeOf(verifyHeldKeyPresentation(badSigPres, { ...h.options, sessionId: SESSION_B, accountId: ACCOUNT_B })),
    ).toBe("bad-kb-signature");
    expect(h.keyPinStore.getPinnedKey(AUDIENCE, ACCOUNT_B)).toBeUndefined();
    const validPresB = `${sdJwtWithoutKb}${buildKbJwt({
      sdJwtWithoutKb,
      nonce: nonceFail,
    })}`;
    expect(
      await codeOf(verifyHeldKeyPresentation(validPresB, { ...h.options, sessionId: SESSION_B, accountId: ACCOUNT_B })),
    ).toBe("nonce-replayed");
  });

  test("enforces 1:1 account<->did:key pinning, supports repin/unpin, and isolates across audiences", async () => {
    const h = createHarness();
    const sd1 = sdJwtWithDomainOnly({ keyDid: KEY_DID_1, jwk: KEY_JWK_1 });
    const sd2 = sdJwtWithDomainOnly({ keyDid: KEY_DID_2, jwk: KEY_JWK_2 });

    // Pin ACCOUNT_A <-> KEY_DID_1 on AUDIENCE
    const n1 = h.nonceStore.issue(AUDIENCE, SESSION_A);
    expect(
      await codeOf(verifyHeldKeyPresentation(`${sd1}${buildKbJwt({ sdJwtWithoutKb: sd1, nonce: n1 })}`, h.options)),
    ).toBe("ok");

    // ACCOUNT_A presenting KEY_DID_2 on AUDIENCE is refused with key-pin-mismatch
    const n2 = h.nonceStore.issue(AUDIENCE, SESSION_A);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sd2}${buildKbJwt({ sdJwtWithoutKb: sd2, nonce: n2, signingSeed: KEY_SEED_2 })}`,
          h.options,
        ),
      ),
    ).toBe("key-pin-mismatch");
    expect(h.keyPinStore.getPinnedKey(AUDIENCE, ACCOUNT_A)).toBe(KEY_DID_1);

    // ACCOUNT_B presenting KEY_DID_1 on AUDIENCE is refused with key-pin-mismatch
    const n3 = h.nonceStore.issue(AUDIENCE, SESSION_B);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(`${sd1}${buildKbJwt({ sdJwtWithoutKb: sd1, nonce: n3 })}`, {
          ...h.options,
          sessionId: SESSION_B,
          accountId: ACCOUNT_B,
        }),
      ),
    ).toBe("key-pin-mismatch");
    expect(h.keyPinStore.getPinnedAccount(AUDIENCE, KEY_DID_1)).toBe(ACCOUNT_A);

    // Pin ACCOUNT_B <-> KEY_DID_2, then test explicit repin conflict, unpin, and rotation
    expect(await h.keyPinStore.pinOrVerify(AUDIENCE, ACCOUNT_B, KEY_DID_2)).toEqual({ status: "pinned" });
    expect(await h.keyPinStore.repin(AUDIENCE, ACCOUNT_A, KEY_DID_2)).toEqual({
      status: "conflict",
      reason: "key-pinned-other-account",
    });
    expect(await h.keyPinStore.unpin(AUDIENCE, ACCOUNT_B)).toBe(true);
    expect(await h.keyPinStore.unpin(AUDIENCE, ACCOUNT_B)).toBe(false);
    expect(await h.keyPinStore.repin(AUDIENCE, ACCOUNT_A, KEY_DID_2)).toEqual({ status: "pinned" });
    expect(await h.keyPinStore.repin(AUDIENCE, ACCOUNT_A, KEY_DID_2)).toEqual({ status: "matched" });
    expect(h.keyPinStore.getPinnedAccount(AUDIENCE, KEY_DID_1)).toBeUndefined();
    expect(await h.keyPinStore.pinOrVerify(AUDIENCE, ACCOUNT_B, KEY_DID_1)).toEqual({ status: "pinned" });

    // Independent verifier audience can pin ACCOUNT_A to KEY_DID_1 cleanly
    const nOther = h.nonceStore.issue(OTHER_AUDIENCE, SESSION_A);
    const otherRes = await verifyHeldKeyPresentation(
      `${sd1}${buildKbJwt({ sdJwtWithoutKb: sd1, nonce: nOther, aud: OTHER_AUDIENCE, signingSeed: KEY_SEED_1 })}`,
      { ...h.options, audience: OTHER_AUDIENCE },
    );
    expect(otherRes.pinStatus).toBe("pinned");
    expect(otherRes.subject).toBe(KEY_DID_1);
  });

  test("enforces kb+jwt iat clock window [-300s, +60s] and maxPresentationChars (16384)", async () => {
    const h = createHarness();
    const sdJwtWithoutKb = sdJwtWithDomainOnly();

    // Boundary iat values succeed
    const nMin = h.nonceStore.issue(AUDIENCE, SESSION_A);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nMin, iat: NOW_S - KB_JWT_MAX_AGE_SECONDS })}`,
          h.options,
        ),
      ),
    ).toBe("ok");
    const nMax = h.nonceStore.issue(AUDIENCE, SESSION_A);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nMax, iat: NOW_S + KB_JWT_MAX_FUTURE_SKEW_SECONDS })}`,
          h.options,
        ),
      ),
    ).toBe("ok");

    // Out-of-window or non-positive iat refused BEFORE spending nonce
    const nReuse = h.nonceStore.issue(AUDIENCE, SESSION_A);
    for (const badIat of [NOW_S - KB_JWT_MAX_AGE_SECONDS - 1, NOW_S + KB_JWT_MAX_FUTURE_SKEW_SECONDS + 1, 0, -1]) {
      expect(
        await codeOf(
          verifyHeldKeyPresentation(
            `${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nReuse, iat: badIat })}`,
            h.options,
          ),
        ),
      ).toBe("bad-kb-jwt");
    }
    expect(
      await codeOf(
        verifyHeldKeyPresentation(`${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb, nonce: nReuse })}`, h.options),
      ),
    ).toBe("ok");

    // Oversized presentation (> 16384 chars) refused
    const oversized = `${sdJwtWithoutKb}${"a".repeat(KB_JWT_MAX_PRESENTATION_CHARS - sdJwtWithoutKb.length + 1)}`;
    expect(await codeOf(verifyHeldKeyPresentation(oversized, h.options))).toBe("bad-presentation");
  });

  test("refuses malformed kb+jwt headers, payloads, audiences, nonces, sd_hash, and signatures", async () => {
    const h = createHarness();
    const sdJwtWithoutKb = sdJwtWithDomainOnly();
    const L = (1n << 252n) + 27742317777372353535851937790883648493n;
    const bumpS = (sig: Uint8Array) => {
      let s = 0n;
      for (let i = 31; i >= 0; i -= 1) s = (s << 8n) | BigInt(sig[32 + i]!);
      s += L;
      const out = sig.slice();
      for (let i = 0; i < 32; i += 1) {
        out[32 + i] = Number(s & 0xffn);
        s >>= 8n;
      }
      return out;
    };

    // Missing kb+jwt
    expect(await codeOf(verifyHeldKeyPresentation(sdJwtWithoutKb, h.options))).toBe("bad-kb-jwt");

    // Header checks
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            header: (hdr) => ({ ...hdr, typ: "jwt" }),
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            header: (hdr) => ({ ...hdr, alg: "ES256" }),
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            header: (hdr) => ({ ...hdr, extra: true }),
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");

    // Payload checks
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            payload: (p) => ({ ...p, extra: 1 }),
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            aud: OTHER_AUDIENCE,
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: "short",
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-nonce");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: "AbCdEfGhIjKlMnOpQrSt_-",
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-nonce");

    // sd_hash without trailing ~ is refused
    const withoutTrailing = sdJwtWithoutKb.slice(0, -1);
    const badHash = encodeBase64Url(sha256(asciiBytes(withoutTrailing)));
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            sdHash: badHash,
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-jwt");

    // Flipped signature byte and non-canonical S refused with bad-kb-signature
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            signature: (sig) => {
              const bad = sig.slice();
              bad[0] ^= 1;
              return bad;
            },
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-signature");
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${sdJwtWithoutKb}${buildKbJwt({
            sdJwtWithoutKb,
            nonce: h.nonceStore.issue(AUDIENCE, SESSION_A),
            signature: bumpS,
          })}`,
          h.options,
        ),
      ),
    ).toBe("bad-kb-signature");

    // Bad audiences rejected as bad-config
    for (const badAud of [
      "forum.example.com",
      "http://forum.example.com",
      "https://forum.example.com:443",
      "https://forum.example.com/",
      "https://user@forum.example.com",
    ]) {
      expect(() => assertValidKbAudience(badAud)).toThrow(HeldCredentialError);
      expect(
        await codeOf(
          verifyHeldKeyPresentation(`${sdJwtWithoutKb}${buildKbJwt({ sdJwtWithoutKb })}`, {
            ...h.options,
            audience: badAud,
          }),
        ),
      ).toBe("bad-config");
    }
  });

  test("cross-profile isolation: SIWE verifier rejects email-key-held and kb+jwt verifier rejects email-held", async () => {
    const h = createHarness();
    const keySdJwt = sdJwtWithDomainOnly();
    const pkhStore = new InMemoryNonceStore();
    const pkhNonce = pkhStore.issue("forum.example.com", ETH_SUB);
    const siweMsg = [
      `forum.example.com wants you to sign in with your Ethereum account:`,
      ETH_ADDR,
      "",
      "Present a TinyCloud held credential",
      "",
      "URI: https://forum.example.com",
      "Version: 1",
      "Chain ID: 1",
      `Nonce: ${pkhNonce}`,
      "Issued At: 2026-10-20T00:00:00Z",
      "Resources:",
      `- urn:tinycloud:sd-hash:${sdHash(keySdJwt)}`,
    ].join("\n");
    const prefix = asciiBytes(`\x19Ethereum Signed Message:\n${new TextEncoder().encode(siweMsg).length}`);
    const sig = secp256k1.sign(keccak_256(Uint8Array.from([...prefix, ...new TextEncoder().encode(siweMsg)])), ETH_KEY);
    const siweSig = `0x${bytesToHex(sig.toCompactRawBytes())}${(27 + sig.recovery).toString(16)}`;

    expect(
      await codeOf(
        verifyHeldPresentation(
          { sdJwt: keySdJwt, siwe: { message: siweMsg, signature: siweSig } },
          {
            now: NOW,
            issuerSet: h.issuerSet,
            acceptedIssuers: [{ issuerDid: ISSUER_DID }],
            acceptedProfiles: [{ profile: EMAIL_KEY_HELD_PROFILE, profileVersion: 1 }],
            didMethods: { issuer: ["web"] },
            audience: "forum.example.com",
            nonceStore: pkhStore,
            callerAccount: ETH_SUB,
          },
        ),
      ),
    ).toBe("profile-mismatch");

    const accountSdJwt = selectDisclosures(
      buildKeyHeldSdJwt({
        payload: (p) => {
          const { cnf: _, ...rest } = p;
          return {
            ...rest,
            profile: EMAIL_HELD_ROW.profile,
            sub: ETH_SUB,
            holderBinding: { did: ETH_SUB, signingDomain: EMAIL_HELD_ROW.bindingDomain },
          };
        },
      }),
      ["emailDomain"],
    );
    const nKey = h.nonceStore.issue(AUDIENCE, SESSION_A);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${accountSdJwt}${buildKbJwt({ sdJwtWithoutKb: accountSdJwt, nonce: nKey })}`,
          {
            ...h.options,
            acceptedProfiles: [{ profile: EMAIL_HELD_ROW.profile, profileVersion: 1 }],
          },
        ),
      ),
    ).toBe("bad-presentation");

    const nUnrecognizedPin = h.nonceStore.issue(AUDIENCE, SESSION_A);
    const validKeySdJwt = selectDisclosures(buildKeyHeldSdJwt(), ["emailDomain"]);
    expect(
      await codeOf(
        verifyHeldKeyPresentation(
          `${validKeySdJwt}${buildKbJwt({ sdJwtWithoutKb: validKeySdJwt, nonce: nUnrecognizedPin })}`,
          {
            ...h.options,
            keyPinStore: {
              pinOrVerify: async () => ({ status: "unexpected" }) as never,
            },
          },
        ),
      ),
    ).toBe("bad-config");
  });
});
